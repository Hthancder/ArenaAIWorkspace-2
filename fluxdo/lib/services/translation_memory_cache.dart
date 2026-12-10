import 'dart:collection';
import 'dart:convert';

import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart' show visibleForTesting;

/// Small process-local translation memory shared by free-form and AI text flows.
/// OCR image-layout translations keep their existing block-specific cache.
///
/// Only SHA-256 request fingerprints are used as keys, so source text and API
/// credentials are never exposed as map keys or written to disk. Entries are
/// complete translations only, bounded by LRU size and age.
class TranslationMemoryCache {
  TranslationMemoryCache._();

  static const int maxEntries = 512;
  static const Duration maxAge = Duration(days: 7);
  static final LinkedHashMap<String, _Entry> _entries = LinkedHashMap();

  static String fingerprint({
    required String service,
    required String model,
    required String sourceLanguage,
    required String targetLanguage,
    required String text,
    String glossaryVersion = '1',
  }) {
    final payload = jsonEncode([
      'translation-v2',
      service,
      model,
      sourceLanguage,
      targetLanguage,
      glossaryVersion,
      text,
    ]);
    return sha256.convert(utf8.encode(payload)).toString();
  }

  static String? read(String key, {DateTime? now}) {
    final entry = _entries.remove(key);
    if (entry == null) return null;
    final instant = now ?? DateTime.now();
    if (!instant.isBefore(entry.createdAt.add(maxAge))) return null;
    _entries[key] = entry;
    return entry.value;
  }

  static void write(String key, String value, {DateTime? now}) {
    if (value.trim().isEmpty) return;
    _entries.remove(key);
    _entries[key] = _Entry(value, now ?? DateTime.now());
    while (_entries.length > maxEntries) {
      _entries.remove(_entries.keys.first);
    }
  }

  static void clear() => _entries.clear();

  @visibleForTesting
  static int get debugLength => _entries.length;
}

class _Entry {
  const _Entry(this.value, this.createdAt);

  final String value;
  final DateTime createdAt;
}
