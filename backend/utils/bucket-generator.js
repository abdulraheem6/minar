/**
 * AUTO BUCKET GENERATOR
 * 
 * Converts prayer times into optimized time buckets
 * This is the SECRET SAUCE for scaling to 1M+ mosques
 */

// ============================================
// 1. MAIN BUCKET GENERATOR
// ============================================

class BucketGenerator {
  constructor(env) {
    this.env = env;
  }

  /**
   * Generate time buckets for a mosque
   * Called whenever prayer times are updated
   */
  async generateBucketsForMosque(mosqueId, prayerTimes, timezone) {
    try {
      // Step 1: Validate times
      this.validatePrayerTimes(prayerTimes);

      // Step 2: Get existing buckets for this mosque
      const existingBuckets = await this.getExistingBuckets(mosqueId);

      // Step 3: Remove from old buckets
      await this.removeFromOldBuckets(mosqueId, existingBuckets);

      // Step 4: Add to new buckets
      const newBuckets = await this.addToNewBuckets(mosqueId, prayerTimes);

      // Step 5: Update schedule record
      await this.updateScheduleRecord(mosqueId, prayerTimes);

      // Step 6: Log the operation
      await this.logBucketUpdate(mosqueId, existingBuckets, newBuckets);

      return {
        success: true,
        mosqueId,
        bucketsAdded: newBuckets.length,
        bucketsRemoved: existingBuckets.length
      };
    } catch (error) {
      console.error(`Bucket generation failed for ${mosqueId}:`, error);
      throw error;
    }
  }

  /**
   * Batch generate buckets (for bulk imports)
   */
  async batchGenerateBuckets(mosques, batchSize = 100) {
    const results = [];

    for (let i = 0; i < mosques.length; i += batchSize) {
      const batch = mosques.slice(i, i + batchSize);
      const batchResults = await Promise.allSettled(
        batch.map(m => this.generateBucketsForMosque(m.id, m.prayerTimes, m.timezone))
      );

      results.push(...batchResults);

      // Add delay between batches to avoid rate limiting
      if (i + batchSize < mosques.length) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    }

    return {
      total: mosques.length,
      successful: results.filter(r => r.status === 'fulfilled').length,
      failed: results.filter(r => r.status === 'rejected').length
    };
  }

  /**
   * Validate prayer times format
   */
  validatePrayerTimes(prayerTimes) {
    const prayers = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
    const timeRegex = /^([0-1][0-9]|2[0-3]):([0-5][0-9])$/;

    for (const prayer of prayers) {
      if (!prayerTimes[prayer]) {
        throw new Error(`Missing prayer time: ${prayer}`);
      }

      if (!timeRegex.test(prayerTimes[prayer])) {
        throw new Error(`Invalid time format for ${prayer}: ${prayerTimes[prayer]}`);
      }
    }

    return true;
  }

  /**
   * Get existing buckets for a mosque
   */
  async getExistingBuckets(mosqueId) {
    const scheduleKey = `schedule_${mosqueId}`;
    const schedule = await this.env.MINAR_KV.get(scheduleKey, 'json');

    if (!schedule) return [];

    const buckets = [];
    for (const prayer of ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']) {
      const time = schedule[prayer];
      if (time) {
        buckets.push({
          time,
          prayer,
          topic: `${mosqueId}_${prayer}`
        });
      }
    }

    return buckets;
  }

  /**
   * Remove mosque from old time buckets
   */
  async removeFromOldBuckets(mosqueId, oldBuckets) {
    const removeOps = [];

    for (const bucket of oldBuckets) {
      const bucketKey = `bucket_${bucket.time}`;
      const currentBucket = await this.env.MINAR_KV.get(bucketKey, 'json');

      if (currentBucket && currentBucket.mosques) {
        // Filter out this mosque
        currentBucket.mosques = currentBucket.mosques.filter(
          m => m !== `${mosqueId}_${bucket.prayer}`
        );

        // Update or delete bucket
        if (currentBucket.mosques.length > 0) {
          await this.env.MINAR_KV.put(bucketKey, JSON.stringify(currentBucket));
          removeOps.push({ bucketKey, action: 'updated', remaining: currentBucket.mosques.length });
        } else {
          await this.env.MINAR_KV.delete(bucketKey);
          removeOps.push({ bucketKey, action: 'deleted' });
        }
      }
    }

    return removeOps;
  }

  /**
   * Add mosque to new time buckets
   */
  async addToNewBuckets(mosqueId, prayerTimes) {
    const addOps = [];

    for (const prayer of ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']) {
      const time = prayerTimes[prayer];
      const topic = `${mosqueId}_${prayer}`;

      // Get or create bucket
      const bucketKey = `bucket_${time}`;
      let bucket = await this.env.MINAR_KV.get(bucketKey, 'json') || { mosques: [] };

      // Add mosque if not already present
      if (!bucket.mosques.includes(topic)) {
        bucket.mosques.push(topic);

        // Sort for consistency (helps with deduplication)
        bucket.mosques.sort();

        // Store bucket
        await this.env.MINAR_KV.put(bucketKey, JSON.stringify(bucket));

        addOps.push({
          bucketKey,
          topic,
          totalInBucket: bucket.mosques.length
        });
      }
    }

    return addOps;
  }

  /**
   * Update or create schedule record
   */
  async updateScheduleRecord(mosqueId, prayerTimes) {
    const scheduleKey = `schedule_${mosqueId}`;

    const schedule = {
      ...prayerTimes,
      lastUpdated: new Date().toISOString(),
      version: 1
    };

    await this.env.MINAR_KV.put(
      scheduleKey,
      JSON.stringify(schedule),
      { expirationTtl: 365 * 24 * 60 * 60 } // 1 year
    );
  }

  /**
   * Log the bucket update for auditing
   */
  async logBucketUpdate(mosqueId, oldBuckets, newBuckets) {
    const logKey = `bucket_update_${mosqueId}_${Date.now()}`;

    await this.env.MINAR_KV.put(
      logKey,
      JSON.stringify({
        mosqueId,
        timestamp: new Date().toISOString(),
        removed: oldBuckets.length,
        added: newBuckets.length,
        oldBuckets: oldBuckets.map(b => b.time),
        newBuckets: newBuckets.map(b => b.bucketKey)
      }),
      { expirationTtl: 30 * 24 * 60 * 60 } // 30 days
    );
  }
}

// ============================================
// 2. BUCKET OPTIMIZATION ENGINE
// ============================================

class BucketOptimizer {
  constructor(env) {
    this.env = env;
  }

  /**
   * Analyze bucket distribution
   * Used to detect and merge empty/sparse buckets
   */
  async analyzeBuckets() {
    const listOptions = { prefix: 'bucket_' };
    const list = await this.env.MINAR_KV.list(listOptions);

    const stats = {
      totalBuckets: 0,
      totalMosques: 0,
      emptyBuckets: 0,
      sparseRatioBuckets: 0, // < 10 mosques
      denseBuckets: 0,
      averageMosquesPerBucket: 0,
      distribution: {}
    };

    for (const key of list.keys) {
      const bucket = await this.env.MINAR_KV.get(key.name, 'json');
      const count = bucket?.mosques?.length || 0;

      stats.totalBuckets++;
      stats.totalMosques += count;

      if (count === 0) stats.emptyBuckets++;
      if (count < 10) stats.sparseRatioBuckets++;
      if (count > 100) stats.denseBuckets++;

      // Track distribution
      const range = Math.floor(count / 10) * 10;
      stats.distribution[range] = (stats.distribution[range] || 0) + 1;
    }

    stats.averageMosquesPerBucket = stats.totalBuckets > 0
      ? Math.round(stats.totalMosques / stats.totalBuckets)
      : 0;

    return stats;
  }

  /**
   * Clean up empty buckets
   */
  async cleanupEmptyBuckets() {
    const listOptions = { prefix: 'bucket_' };
    const list = await this.env.MINAR_KV.list(listOptions);

    let deleted = 0;

    for (const key of list.keys) {
      const bucket = await this.env.MINAR_KV.get(key.name, 'json');

      if (!bucket?.mosques || bucket.mosques.length === 0) {
        await this.env.MINAR_KV.delete(key.name);
        deleted++;
      }
    }

    return { deletedBuckets: deleted };
  }

  /**
   * Get bucket statistics for monitoring
   */
  async getBucketStats() {
    const analysis = await this.analyzeBuckets();
    const listOptions = { prefix: 'bucket_' };
    const list = await this.env.MINAR_KV.list(listOptions);

    // Find most populated bucket
    let maxCount = 0;
    let maxBucket = null;

    for (const key of list.keys) {
      const bucket = await this.env.MINAR_KV.get(key.name, 'json');
      const count = bucket?.mosques?.length || 0;

      if (count > maxCount) {
        maxCount = count;
        maxBucket = key.name;
      }
    }

    return {
      analysis,
      maxPopulatedBucket: maxBucket,
      maxMosquesInBucket: maxCount,
      optimization: {
        emptyBucketCleanup: analysis.emptyBuckets > 0 ? 'RECOMMENDED' : 'OK',
        bucketDistribution: analysis.sparseRatioBuckets / analysis.totalBuckets > 0.3
          ? 'UNBALANCED' : 'BALANCED'
      }
    };
  }
}

// ============================================
// 3. TIME BUCKET UTILITIES
// ============================================

class BucketUtils {
  /**
   * Format time to bucket key (HHMM)
   */
  static formatToBucket(time) {
    if (typeof time === 'string') {
      return time.replace(':', '');
    }
    // If Date object
    const hours = String(time.getHours()).padStart(2, '0');
    const minutes = String(time.getMinutes()).padStart(2, '0');
    return `${hours}${minutes}`;
  }

  /**
   * Parse bucket key back to time
   */
  static parseFromBucket(bucketKey) {
    const match = bucketKey.match(/(\d{2})(\d{2})/);
    if (!match) return null;
    return `${match[1]}:${match[2]}`;
  }

  /**
   * Get all buckets for today
   */
  static getAllBucketsForDay() {
    const buckets = [];
    for (let h = 0; h < 24; h++) {
      for (let m = 0; m < 60; m++) {
        const hours = String(h).padStart(2, '0');
        const minutes = String(m).padStart(2, '0');
        buckets.push(`${hours}${minutes}`);
      }
    }
    return buckets;
  }

  /**
   * Check if time is within business hours
   */
  static isBusinessHours(time) {
    const [hours] = time.split(':').map(Number);
    return hours >= 5 && hours <= 23; // 5 AM to 11 PM
  }

  /**
   * Merge nearby buckets (for optimization)
   */
  static mergeNearbyBuckets(times, proximityMinutes = 5) {
    const sorted = times.sort();
    const merged = [];
    let current = sorted[0];

    for (let i = 1; i < sorted.length; i++) {
      const [h1, m1] = current.split(':').map(Number);
      const [h2, m2] = sorted[i].split(':').map(Number);

      const diffMinutes = (h2 * 60 + m2) - (h1 * 60 + m1);

      if (diffMinutes <= proximityMinutes) {
        // Merge: use average
        const avgTotal = ((h1 * 60 + m1) + (h2 * 60 + m2)) / 2;
        const avgH = Math.floor(avgTotal / 60);
        const avgM = Math.round(avgTotal % 60);
        current = `${String(avgH).padStart(2, '0')}:${String(avgM).padStart(2, '0')}`;
      } else {
        merged.push(current);
        current = sorted[i];
      }
    }

    merged.push(current);
    return merged;
  }
}

// ============================================
// 4. EXPORT FOR CLOUDFLARE WORKER
// ============================================

export { BucketGenerator, BucketOptimizer, BucketUtils };
