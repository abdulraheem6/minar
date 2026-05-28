# Flutter App Architecture - Azan Broadcast System

## Project Structure

```
minar_flutter/
├── lib/
│   ├── main.dart
│   ├── config/
│   │   ├── app_config.dart
│   │   └── fcm_config.dart
│   ├── models/
│   │   ├── mosque.dart
│   │   ├── prayer_time.dart
│   │   ├── user.dart
│   │   └── announcement.dart
│   ├── providers/
│   │   ├── auth_provider.dart
│   │   ├── mosque_provider.dart
│   │   ├── prayer_provider.dart
│   │   └── fcm_provider.dart
│   ├── screens/
│   │   ├── auth/
│   │   │   ├── login_screen.dart
│   │   │   ├── signup_screen.dart
│   │   │   └── phone_verification.dart
│   │   ├── user/
│   │   │   ├── home_screen.dart
│   │   │   ├── mosque_list_screen.dart
│   │   │   ├── prayer_schedule_screen.dart
│   │   │   └── notifications_screen.dart
│   │   ├── imam/
│   │   │   ├── imam_dashboard.dart
│   │   │   ├── update_prayer_times.dart
│   │   │   ├── send_announcement.dart
│   │   │   └── imam_stats.dart
│   │   └── admin/
│   │       ├── admin_dashboard.dart
│   │       ├── mosque_management.dart
│   │       └── system_stats.dart
│   ├── services/
│   │   ├── api_service.dart
│   │   ├── fcm_service.dart
│   │   ├── location_service.dart
│   │   └── database_service.dart
│   ├── widgets/
│   │   ├── prayer_card.dart
│   │   ├── mosque_card.dart
│   │   ├── announcement_banner.dart
│   │   └── countdown_timer.dart
│   └── utils/
│       ├── constants.dart
│       ├── extensions.dart
│       └── logger.dart
├── pubspec.yaml
└── README.md
```

---

## 1. pubspec.yaml Dependencies

```yaml
name: minar_flutter
description: Azan broadcast system for 1M+ mosques
publish_to: 'none'

version: 1.0.0+1

environment:
  sdk: ">=3.0.0 <4.0.0"

dependencies:
  flutter:
    sdk: flutter

  # State Management
  provider: ^6.0.0
  riverpod: ^2.4.0

  # Firebase & FCM
  firebase_core: ^2.24.0
  firebase_messaging: ^14.7.0
  firebase_analytics: ^10.8.0

  # Authentication
  firebase_auth: ^4.16.0
  google_sign_in: ^6.2.0

  # API Communication
  dio: ^5.3.0
  retrofit: ^4.0.0

  # Local Storage
  hive: ^2.2.0
  shared_preferences: ^2.2.0

  # UI
  flutter_screenutil: ^5.9.0
  cached_network_image: ^3.3.0
  lottie: ^2.6.0

  # Geolocation
  geolocator: ^9.0.0
  google_maps_flutter: ^2.5.0

  # Utilities
  intl: ^0.19.0
  timeago: ^3.5.0
  logger: ^2.0.0
  connectivity_plus: ^5.0.0

  # Notifications
  flutter_local_notifications: ^15.1.0

  # Maps & Location
  maps_launcher: ^2.0.0

dev_dependencies:
  flutter_test:
    sdk: flutter
  flutter_lints: ^3.0.0
  build_runner: ^2.4.0
  retrofit_generator: ^8.0.0
  hive_generator: ^2.0.0
```

---

## 2. Main Entry Point (main.dart)

```dart
import 'package:flutter/material.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:provider/provider.dart';
import 'firebase_options.dart';
import 'config/fcm_config.dart';
import 'providers/auth_provider.dart';
import 'providers/mosque_provider.dart';
import 'screens/auth/login_screen.dart';
import 'screens/user/home_screen.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();

  // Initialize Firebase
  await Firebase.initializeApp(
    options: DefaultFirebaseOptions.currentPlatform,
  );

  // Initialize FCM
  await FCMConfig.initializeFCM();

  runApp(const MinAr());
}

class MinAr extends StatelessWidget {
  const MinAr({Key? key}) : super(key: key);

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        ChangeNotifierProvider(create: (_) => AuthProvider()),
        ChangeNotifierProvider(create: (_) => MosqueProvider()),
      ],
      child: MaterialApp(
        title: 'MinAr - Azan Broadcast',
        theme: ThemeData(
          primarySwatch: Colors.green,
          useMaterial3: true,
        ),
        home: Consumer<AuthProvider>(
          builder: (context, auth, _) {
            return auth.isLoggedIn ? const HomeScreen() : const LoginScreen();
          },
        ),
      ),
    );
  }
}
```

---

## 3. Model Classes

### User Model
```dart
class User {
  final String id;
  final String name;
  final String email;
  final String? phone;
  final String? role; // 'user', 'imam', 'admin'
  final String? mosqueId;
  final DateTime createdAt;

  User({
    required this.id,
    required this.name,
    required this.email,
    this.phone,
    this.role = 'user',
    this.mosqueId,
    required this.createdAt,
  });

  factory User.fromJson(Map<String, dynamic> json) => User(
    id: json['id'],
    name: json['name'],
    email: json['email'],
    phone: json['phone'],
    role: json['role'],
    mosqueId: json['mosque_id'],
    createdAt: DateTime.parse(json['created_at']),
  );

  Map<String, dynamic> toJson() => {
    'id': id,
    'name': name,
    'email': email,
    'phone': phone,
    'role': role,
    'mosque_id': mosqueId,
    'created_at': createdAt.toIso8601String(),
  };
}
```

### Prayer Time Model
```dart
class PrayerTime {
  final String mosqueId;
  final String fajr;
  final String dhuhr;
  final String asr;
  final String maghrib;
  final String isha;
  final DateTime updatedAt;

  PrayerTime({
    required this.mosqueId,
    required this.fajr,
    required this.dhuhr,
    required this.asr,
    required this.maghrib,
    required this.isha,
    required this.updatedAt,
  });

  Map<String, String> asMap() => {
    'fajr': fajr,
    'dhuhr': dhuhr,
    'asr': asr,
    'maghrib': maghrib,
    'isha': isha,
  };

  factory PrayerTime.fromJson(Map<String, dynamic> json) => PrayerTime(
    mosqueId: json['mosque_id'],
    fajr: json['fajr'],
    dhuhr: json['dhuhr'],
    asr: json['asr'],
    maghrib: json['maghrib'],
    isha: json['isha'],
    updatedAt: DateTime.parse(json['updated_at']),
  );
}
```

---

## 4. Service Classes

### FCM Service
```dart
class FCMService {
  static final FirebaseMessaging _messaging = FirebaseMessaging.instance;

  static Future<void> initializeFCM() async {
    // Request permission
    NotificationSettings settings = await _messaging.requestPermission(
      alert: true,
      badge: true,
      sound: true,
    );

    if (settings.authorizationStatus == AuthorizationStatus.authorized) {
      print('FCM permission granted');

      // Listen to foreground messages
      FirebaseMessaging.onMessage.listen((RemoteMessage message) {
        _handleForegroundMessage(message);
      });

      // Listen to background messages
      FirebaseMessaging.onBackgroundMessage(_handleBackgroundMessage);

      // Get FCM token
      String? token = await _messaging.getToken();
      print('FCM Token: $token');

      // Subscribe to mosque topics
      await subscribeToMosqueTopic('mosque_1_fajr');
    }
  }

  static Future<void> subscribeToMosqueTopic(String topic) async {
    await _messaging.subscribeToTopic(topic);
    print('Subscribed to $topic');
  }

  static Future<void> unsubscribeFromTopic(String topic) async {
    await _messaging.unsubscribeFromTopic(topic);
    print('Unsubscribed from $topic');
  }

  static void _handleForegroundMessage(RemoteMessage message) {
    print('Foreground message received: ${message.notification?.title}');
    // Show local notification
  }

  static Future<void> _handleBackgroundMessage(RemoteMessage message) async {
    print('Background message received: ${message.notification?.title}');
  }
}
```

### API Service
```dart
class APIService {
  static const String baseUrl = 'https://api.minar.workers.dev';

  final Dio _dio = Dio(
    BaseOptions(
      baseUrl: baseUrl,
      connectTimeout: const Duration(seconds: 10),
      receiveTimeout: const Duration(seconds: 10),
    ),
  );

  Future<Response> createMosque(String name, String city, String timezone) {
    return _dio.post(
      '/api/mosque/create',
      data: {
        'name': name,
        'city': city,
        'timezone': timezone,
      },
    );
  }

  Future<Response> updatePrayerTimes(
    String mosqueId,
    Map<String, String> prayerTimes,
  ) {
    return _dio.post(
      '/api/mosque/update-times',
      data: {
        'mosque_id': mosqueId,
        'prayer_times': prayerTimes,
      },
    );
  }

  Future<Response> listSchedules() {
    return _dio.get('/api/schedule/list');
  }
}
```

---

## 5. Auth Provider

```dart
class AuthProvider extends ChangeNotifier {
  final FirebaseAuth _auth = FirebaseAuth.instance;
  User? _currentUser;

  User? get currentUser => _currentUser;
  bool get isLoggedIn => _currentUser != null;

  Future<void> signUp(String email, String password, String name) async {
    try {
      UserCredential credential = await _auth.createUserWithEmailAndPassword(
        email: email,
        password: password,
      );

      await credential.user?.updateDisplayName(name);

      _currentUser = User(
        id: credential.user!.uid,
        name: name,
        email: email,
        createdAt: DateTime.now(),
      );

      notifyListeners();
    } on FirebaseAuthException catch (e) {
      throw e.message ?? 'Sign up failed';
    }
  }

  Future<void> login(String email, String password) async {
    try {
      UserCredential credential = await _auth.signInWithEmailAndPassword(
        email: email,
        password: password,
      );

      _currentUser = User(
        id: credential.user!.uid,
        name: credential.user!.displayName ?? 'User',
        email: email,
        createdAt: DateTime.now(),
      );

      notifyListeners();
    } on FirebaseAuthException catch (e) {
      throw e.message ?? 'Login failed';
    }
  }

  Future<void> logout() async {
    await _auth.signOut();
    _currentUser = null;
    notifyListeners();
  }
}
```

---

## 6. Mosque Provider

```dart
class MosqueProvider extends ChangeNotifier {
  final APIService _api = APIService();
  List<Mosque> _mosques = [];

  List<Mosque> get mosques => _mosques;

  Future<void> fetchMosques() async {
    try {
      final response = await _api.listSchedules();
      // Parse and set _mosques
      notifyListeners();
    } catch (e) {
      print('Error fetching mosques: $e');
    }
  }

  Future<void> createMosque(String name, String city, String timezone) async {
    try {
      await _api.createMosque(name, city, timezone);
      notifyListeners();
    } catch (e) {
      throw e;
    }
  }
}
```

---

## 7. Key Features

### User Features
- ✅ Browse nearby mosques
- ✅ Subscribe to prayer notifications
- ✅ View prayer schedule
- ✅ Read announcements
- ✅ Track prayer attendance (optional)

### Imam Features
- ✅ Update prayer times
- ✅ Send announcements
- ✅ View mosque statistics
- ✅ Manage users/subscriptions

### Admin Features
- ✅ System dashboard
- ✅ Mosque management
- ✅ User analytics
- ✅ Performance monitoring

---

## 8. Deployment

### Build Release APK
```bash
flutter build apk --release
```

### Build iOS
```bash
flutter build ios --release
```

### Deploy to Play Store
```bash
flutter pub get
flutter build appbundle --release
```

---
