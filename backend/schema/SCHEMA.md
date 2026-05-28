# AZAN BROADCAST - Data Schema

## Overview
Complete KV and D1 schema for 1 Million Mosque System

---

## 1. CLOUDFLARE KV STORAGE

### Time Buckets (Core System)
```
Key: bucket_0510
Value: {
  "mosques": [
    "mosque_1_fajr",
    "mosque_900_fajr",
    "mosque_5550_fajr"
  ]
}

Key: bucket_1230
Value: {
  "mosques": [
    "mosque_1_dhuhr",
    "mosque_100_dhuhr",
    "mosque_8900_dhuhr"
  ]
}
```

**Frequency**: 1,440 buckets per day (24h × 60 min)
**Scale**: Stays constant even with 1M mosques
**Cost impact**: MINIMAL ✅

---

### Mosque Configuration
```
Key: mosque_1
Value: {
  "id": "mosque_1",
  "name": "Jama Masjid",
  "city": "Delhi",
  "timezone": "IST",
  "lat": 28.6562,
  "lng": 77.2410,
  "createdAt": "2024-01-15T10:30:00Z",
  "imam_ids": ["imam_1", "imam_2"],
  "active": true
}
```

**Frequency**: 1 per mosque
**Scale at 1M**: ~500 MB (very small)
**TTL**: None (permanent)

---

### Prayer Times Schedule
```
Key: schedule_mosque_1
Value: {
  "fajr": "05:10",
  "dhuhr": "12:30",
  "asr": "15:45",
  "maghrib": "18:25",
  "isha": "19:45",
  "lastUpdated": "2024-05-28T08:00:00Z"
}
```

**Frequency**: 1 per mosque
**Scale at 1M**: ~10 MB
**TTL**: 1 year
**Update frequency**: 1-2 times per month

---

### Announcements (Imam)
```
Key: announcement_mosque_1
Value: {
  "id": "ann_001",
  "type": "isha_special",
  "message": "Special Taraweeh tonight",
  "time": "19:45",
  "createdAt": "2024-05-28T15:00:00Z",
  "createdBy": "imam_1",
  "targetDevices": 500,
  "active": true
}
```

**Frequency**: 1-5 per mosque per day
**Scale at 1M**: ~100 MB
**TTL**: 30 days

---

### FCM Tokens (User Subscriptions)
```
Key: user_fcm_tokens_mosque_1_fajr
Value: {
  "tokens": [
    "fcm_token_user_1001",
    "fcm_token_user_1002",
    "fcm_token_user_1003"
  ],
  "count": 500,
  "lastUpdated": "2024-05-28T10:00:00Z"
}
```

**Frequency**: 1 per mosque per prayer
**Scale at 1M**: ~5 GB (5 tokens per user avg)
**Update**: Every 24-48 hours

---

### Execution Logs
```
Key: log_0510_2024_05_28
Value: {
  "timestamp": "2024-05-28T05:10:00Z",
  "bucket": "bucket_0510",
  "successful": 45000,
  "failed": 2,
  "totalMosques": 45002,
  "duration_ms": 2300
}
```

**Frequency**: 1,440 per day
**Scale at 1M**: ~500 MB per month
**TTL**: 30 days (auto-delete)

---

## 2. CLOUDFLARE D1 (SQL DATABASE)

For data requiring complex queries and transactions.

### Mosques Table
```sql
CREATE TABLE mosques (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT,
  timezone TEXT NOT NULL,
  lat REAL,
  lng REAL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  active BOOLEAN DEFAULT true,
  INDEX (city),
  INDEX (timezone)
);
```

---

### Prayer Times Table
```sql
CREATE TABLE prayer_times (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mosque_id TEXT NOT NULL,
  fajr TIME NOT NULL,
  dhuhr TIME NOT NULL,
  asr TIME NOT NULL,
  maghrib TIME NOT NULL,
  isha TIME NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (mosque_id) REFERENCES mosques(id),
  INDEX (mosque_id),
  INDEX (updated_at)
);
```

---

### Imams Table
```sql
CREATE TABLE imams (
  id TEXT PRIMARY KEY,
  mosque_id TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT UNIQUE,
  phone TEXT,
  role TEXT DEFAULT 'imam',
  fcm_token TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (mosque_id) REFERENCES mosques(id),
  INDEX (mosque_id),
  INDEX (email)
);
```

---

### Announcements Table
```sql
CREATE TABLE announcements (
  id TEXT PRIMARY KEY,
  mosque_id TEXT NOT NULL,
  type TEXT,
  message TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME,
  active BOOLEAN DEFAULT true,
  FOREIGN KEY (mosque_id) REFERENCES mosques(id),
  FOREIGN KEY (created_by) REFERENCES imams(id),
  INDEX (mosque_id),
  INDEX (expires_at)
);
```

---

### Users Table
```sql
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE,
  phone TEXT,
  firebase_uid TEXT UNIQUE,
  mosque_id TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (mosque_id) REFERENCES mosques(id),
  INDEX (mosque_id),
  INDEX (firebase_uid)
);
```

---

### User Subscriptions Table
```sql
CREATE TABLE user_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  mosque_id TEXT NOT NULL,
  fcm_token TEXT UNIQUE,
  prayers JSON DEFAULT '["fajr","dhuhr","asr","maghrib","isha"]',
  announcements BOOLEAN DEFAULT true,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (mosque_id) REFERENCES mosques(id),
  INDEX (user_id),
  INDEX (mosque_id),
  UNIQUE(user_id, mosque_id)
);
```

---

### Audit Log Table
```sql
CREATE TABLE audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  created_by TEXT,
  details JSON,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX (entity_type),
  INDEX (created_by),
  INDEX (created_at)
);
```

---

## 3. HYBRID STRATEGY (Best for 1M Scale)

### Use KV For:
- ✅ Time buckets (HOT data, accessed every minute)
- ✅ Mosque config (frequently read)
- ✅ FCM tokens (direct push)
- ✅ Session cache
- ✅ Rate limiting

### Use D1 For:
- ✅ Mosque master data (indexed queries)
- ✅ Prayer times (reporting, history)
- ✅ User management (complex queries)
- ✅ Audit logs (compliance)
- ✅ Announcements (archival)

---

## 4. COST BREAKDOWN AT 1M SCALE

### KV Storage (1M mosques)
- Mosque configs: ~100 MB
- Prayer schedules: ~10 MB
- Time buckets: ~50 MB
- FCM tokens: ~5 GB
- Announcements: ~100 MB
- **Total: ~5.3 GB**
- **Cost**: ₹3,000-8,000/month

### D1 Database
- Mosques: 100,000 records
- Prayer times: 100,000 records
- Users: 1,000,000 records
- User subscriptions: 10,000,000 records
- **Total: ~500 MB**
- **Cost**: ₹5,000-12,000/month

### API Calls & Compute
- **1,440 scheduled triggers/day** = minimal
- **Imam API calls**: ~1,000/day = minimal
- **User registrations**: variable
- **Cost**: ₹2,000-5,000/month

### FCM Push
- **Cost**: ₹0 (free tier covers millions)

---

## 5. SCALING CONSIDERATIONS

### At 10M Mosques
- Add read replicas for D1
- Implement KV purging strategy
- Separate regional buckets by timezone

### At 100M Mosques
- Shard KV by timezone
- Use Durable Objects for state
- Implement message queuing (Kafka)

---
