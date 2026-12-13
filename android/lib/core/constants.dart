class AppConstants {
  // عنوان الخادم الافتراضي (الرابط الثابت للنظام) — قابل للتجاوز وقت البناء:
  // flutter build apk --dart-define=API_BASE_URL=https://example.com/api
  static const String _envApiBaseUrl = String.fromEnvironment('API_BASE_URL');
  static const String defaultApiBaseUrl = 'https://desktop-em2scqa.tail71fda9.ts.net/api';
  static const String apiBaseUrl = _envApiBaseUrl != '' ? _envApiBaseUrl : defaultApiBaseUrl;

  // Local storage keys
  static const String jwtKey = 'jwt_token';
  static const String userKey = 'user_data';
  static const String serverUrlKey = 'server_base_url';

  // Map settings
  static const double defaultZoom = 15.0;
  static const double minZoom = 5.0;
  static const double maxZoom = 20.0;

  // Tracking interval (seconds)
  static const int trackingIntervalSeconds = 10;
  static const int signalScanIntervalSeconds = 10;

  // Tile cache
  static const String tileCacheStore = 'wifi_map_cache';
  static const Duration tileCacheDuration = Duration(days: 30);
}
