/**
 * AZAN BROADCAST SYSTEM - Cloudflare Worker
 * Handles time-bucket based scheduling for 1M+ mosques
 * 
 * Architecture:
 * - Time buckets (1440 per day max)
 * - FCM push integration
 * - KV/D1 storage
 */

// ============================================
// 1. MAIN SCHEDULER (runs every minute via cron)
// ============================================

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const pathname = url.pathname;

    // API Routes
    if (pathname === '/api/mosque/create') {
      return handleCreateMosque(request, env);
    } else if (pathname === '/api/mosque/update-times') {
      return handleUpdatePrayerTimes(request, env);
    } else if (pathname === '/api/schedule/list') {
      return handleListSchedules(request, env);
    } else if (pathname.startsWith('/api/imam/')) {
      return handleImamPanel(request, env);
    }

    return new Response('Not Found', { status: 404 });
  },

  // Cloudflare Cron Trigger (every minute)
  async scheduled(event, env, ctx) {
    try {
      await triggerAzanBroadcast(env);
    } catch (error) {
      console.error('Scheduler error:', error);
    }
  }
};

// ============================================
// 2. CORE SCHEDULING LOGIC (Every minute)
// ============================================

async function triggerAzanBroadcast(env) {
  const now = new Date();
  const currentTime = formatTime(now);
  const bucketKey = `bucket_${currentTime}`;

  console.log(`[${currentTime}] Checking bucket: ${bucketKey}`);

  // 1. Get all mosques scheduled for this time
  const bucket = await env.MINAR_KV.get(bucketKey, 'json');

  if (!bucket || !bucket.mosques || bucket.mosques.length === 0) {
    console.log(`[${currentTime}] No mosques scheduled`);
    return;
  }

  console.log(`[${currentTime}] Found ${bucket.mosques.length} mosques`);

  // 2. Send FCM notifications in parallel
  const fcmPromises = bucket.mosques.map(mosqueTopic => 
    sendFCMNotification(env, mosqueTopic)
  );

  const results = await Promise.allSettled(fcmPromises);

  // 3. Log results
  const successful = results.filter(r => r.status === 'fulfilled').length;
  const failed = results.filter(r => r.status === 'rejected').length;

  console.log(`[${currentTime}] Sent: ${successful}, Failed: ${failed}`);

  // 4. Store execution log
  await env.MINAR_KV.put(
    `log_${bucketKey}`,
    JSON.stringify({
      timestamp: now.toISOString(),
      successful,
      failed,
      totalMosques: bucket.mosques.length
    })
  );
}

// ============================================
// 3. TIME BUCKET MANAGEMENT
// ============================================

/**
 * Generate time buckets when imam updates prayer times
 * This is the KEY to scalability
 */
async function rebuildTimeBuckets(env, mosqueId, prayerTimes, timezone) {
  try {
    // 1. Get mosque config
    const mosque = await env.MINAR_KV.get(`mosque_${mosqueId}`, 'json');
    if (!mosque) throw new Error('Mosque not found');

    // 2. Get old schedule to remove from old buckets
    const oldScheduleKey = `schedule_${mosqueId}`;
    const oldSchedule = await env.MINAR_KV.get(oldScheduleKey, 'json');

    // 3. Remove from old buckets
    if (oldSchedule) {
      for (const prayer of ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']) {
        const oldTime = oldSchedule[prayer];
        if (oldTime) {
          const oldBucketKey = `bucket_${oldTime}`;
          const oldBucket = await env.MINAR_KV.get(oldBucketKey, 'json') || { mosques: [] };
          
          oldBucket.mosques = oldBucket.mosques.filter(
            m => m !== `${mosqueId}_${prayer}`
          );
          
          if (oldBucket.mosques.length > 0) {
            await env.MINAR_KV.put(oldBucketKey, JSON.stringify(oldBucket));
          } else {
            await env.MINAR_KV.delete(oldBucketKey);
          }
        }
      }
    }

    // 4. Add to new buckets
    for (const prayer of ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']) {
      const time = prayerTimes[prayer];
      if (time) {
        const bucketKey = `bucket_${time}`;
        const bucket = await env.MINAR_KV.get(bucketKey, 'json') || { mosques: [] };
        
        if (!bucket.mosques.includes(`${mosqueId}_${prayer}`)) {
          bucket.mosques.push(`${mosqueId}_${prayer}`);
        }
        
        await env.MINAR_KV.put(bucketKey, JSON.stringify(bucket));
      }
    }

    // 5. Store new schedule
    await env.MINAR_KV.put(
      oldScheduleKey,
      JSON.stringify(prayerTimes),
      { expirationTtl: 365 * 24 * 60 * 60 } // 1 year
    );

    console.log(`Rebuilt buckets for mosque ${mosqueId}`);
    return { success: true };
  } catch (error) {
    console.error('Bucket rebuild error:', error);
    throw error;
  }
}

// ============================================
// 4. FCM PUSH NOTIFICATION
// ============================================

async function sendFCMNotification(env, mosqueTopic) {
  const [mosqueId, prayer] = mosqueTopic.split('_');

  // Get mosque name
  const mosque = await env.MINAR_KV.get(`mosque_${mosqueId}`, 'json');
  if (!mosque) throw new Error(`Mosque ${mosqueId} not found`);

  const prayerLabels = {
    fajr: 'Fajr',
    dhuhr: 'Dhuhr',
    asr: 'Asr',
    maghrib: 'Maghrib',
    isha: 'Isha'
  };

  const payload = {
    message: {
      topic: mosqueTopic,
      notification: {
        title: `🕌 ${mosque.name}`,
        body: `${prayerLabels[prayer]} prayer time`
      },
      android: {
        priority: 'high',
        notification: {
          sound: 'default',
          channel_id: 'azan_channel'
        }
      },
      apns: {
        payload: {
          aps: {
            sound: 'default',
            alert: {
              title: `🕌 ${mosque.name}`,
              body: `${prayerLabels[prayer]} prayer time`
            }
          }
        }
      }
    }
  };

  // Send to FCM
  const response = await fetch('https://fcm.googleapis.com/v1/projects/YOUR_FCM_PROJECT/messages:send', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${await getServiceAccountToken(env)}`
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`FCM Error: ${error}`);
  }

  return response.json();
}

// ============================================
// 5. IMAM PANEL API ROUTES
// ============================================

async function handleCreateMosque(request, env) {
  if (request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  try {
    const data = await request.json();
    const { name, city, timezone, lat, lng } = data;

    if (!name || !timezone) {
      return new Response(
        JSON.stringify({ error: 'Missing required fields' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Generate unique mosque ID
    const mosqueId = `mosque_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    // Store mosque config
    await env.MINAR_KV.put(
      `mosque_${mosqueId}`,
      JSON.stringify({
        id: mosqueId,
        name,
        city,
        timezone,
        lat,
        lng,
        createdAt: new Date().toISOString()
      })
    );

    return new Response(
      JSON.stringify({ success: true, mosqueId }),
      { status: 201, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    return new Response(
      JSON.stringify({ error: error.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

async function handleUpdatePrayerTimes(request, env) {
  if (request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  try {
    const data = await request.json();
    const { mosqueId, prayerTimes, timezone } = data;

    if (!mosqueId || !prayerTimes) {
      return new Response(
        JSON.stringify({ error: 'Missing required fields' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Rebuild time buckets
    await rebuildTimeBuckets(env, mosqueId, prayerTimes, timezone);

    return new Response(
      JSON.stringify({ success: true, message: 'Prayer times updated' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    return new Response(
      JSON.stringify({ error: error.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

async function handleListSchedules(request, env) {
  try {
    // Get all bucket keys
    const listOptions = { prefix: 'bucket_' };
    const list = await env.MINAR_KV.list(listOptions);

    const schedules = [];
    for (const key of list.keys) {
      const bucket = await env.MINAR_KV.get(key.name, 'json');
      schedules.push({
        time: key.name.replace('bucket_', ''),
        mosqueCount: bucket?.mosques?.length || 0
      });
    }

    return new Response(
      JSON.stringify({ schedules: schedules.sort() }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    return new Response(
      JSON.stringify({ error: error.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

async function handleImamPanel(request, env) {
  // Placeholder for additional imam features
  return new Response(
    JSON.stringify({ message: 'Imam panel endpoint' }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

// ============================================
// 6. UTILITY FUNCTIONS
// ============================================

function formatTime(date) {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}${minutes}`;
}

async function getServiceAccountToken(env) {
  // Cache token in KV for 1 hour
  const cached = await env.MINAR_KV.get('fcm_token');
  if (cached) return cached;

  // Request new token from Google
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: createJWT(env)
    })
  });

  const data = await response.json();
  const token = data.access_token;

  // Cache for 1 hour
  await env.MINAR_KV.put('fcm_token', token, { expirationTtl: 3600 });

  return token;
}

function createJWT(env) {
  // Implement JWT creation for service account authentication
  // This requires your Firebase service account key
  return ''; // Placeholder
}
