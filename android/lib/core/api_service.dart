import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'constants.dart';

class ApiService {
  static final ApiService _instance = ApiService._internal();
  factory ApiService() => _instance;
  ApiService._internal();

  String? _token;

  Future<String?> getToken() async {
    if (_token != null) return _token;
    final prefs = await SharedPreferences.getInstance();
    _token = prefs.getString(AppConstants.jwtKey);
    return _token;
  }

  Future<void> setToken(String token) async {
    _token = token;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(AppConstants.jwtKey, token);
  }

  Future<void> clearToken() async {
    _token = null;
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(AppConstants.jwtKey);
    await prefs.remove(AppConstants.userKey);
  }

  // عنوان الخادم: المحفوظ من شاشة الدخول إن وُجد، وإلا الافتراضي (الرابط الثابت/وقت البناء)
  String normalizeBaseUrl(String raw) {
    var u = raw.trim();
    while (u.endsWith('/')) {
      u = u.substring(0, u.length - 1);
    }
    if (u.isEmpty) return AppConstants.apiBaseUrl;
    if (u.endsWith('/api')) return u;
    return '$u/api';
  }

  Future<String> getBaseUrl() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getString(AppConstants.serverUrlKey);
    if (saved != null && saved.trim().isNotEmpty) return normalizeBaseUrl(saved);
    return AppConstants.apiBaseUrl;
  }

  Future<void> setServerUrl(String raw) async {
    final prefs = await SharedPreferences.getInstance();
    final v = raw.trim();
    if (v.isEmpty) {
      await prefs.remove(AppConstants.serverUrlKey);
    } else {
      await prefs.setString(AppConstants.serverUrlKey, v);
    }
  }

  Map<String, String> get _headers => {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
  };

  Future<Map<String, String>> get _authHeaders async {
    final token = await getToken();
    return {
      ..._headers,
      if (token != null) 'Authorization': 'Bearer $token',
    };
  }

  Future<dynamic> get(String path) async {
    final base = await getBaseUrl();
    final response = await http.get(
      Uri.parse('$base$path'),
      headers: await _authHeaders,
    );
    return _handleResponse(response);
  }

  Future<dynamic> post(String path, {Map<String, dynamic>? body}) async {
    final base = await getBaseUrl();
    final response = await http.post(
      Uri.parse('$base$path'),
      headers: await _authHeaders,
      body: body != null ? jsonEncode(body) : null,
    );
    return _handleResponse(response);
  }

  Future<dynamic> put(String path, {Map<String, dynamic>? body}) async {
    final base = await getBaseUrl();
    final response = await http.put(
      Uri.parse('$base$path'),
      headers: await _authHeaders,
      body: body != null ? jsonEncode(body) : null,
    );
    return _handleResponse(response);
  }

  Future<dynamic> delete(String path) async {
    final base = await getBaseUrl();
    final response = await http.delete(
      Uri.parse('$base$path'),
      headers: await _authHeaders,
    );
    return _handleResponse(response);
  }

  dynamic _handleResponse(http.Response response) {
    Map<String, dynamic> body;
    try {
      final decoded = jsonDecode(response.body);
      body = decoded is Map ? Map<String, dynamic>.from(decoded) : <String, dynamic>{};
    } catch (_) {
      throw Exception(
          'تعذر الاتصال بالخادم (HTTP ${response.statusCode}) — تحقق من عنوان الخادم في شاشة الدخول');
    }
    if (response.statusCode >= 200 && response.statusCode < 300) {
      return body;
    } else {
      throw Exception(body['error'] ?? 'حدث خطأ');
    }
  }
}

final apiService = ApiService();
