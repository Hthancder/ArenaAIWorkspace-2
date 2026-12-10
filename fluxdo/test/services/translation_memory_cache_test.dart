import 'package:flutter_test/flutter_test.dart';
import 'package:fluxdo/services/translation_memory_cache.dart';

void main() {
  setUp(TranslationMemoryCache.clear);

  test('fingerprints are opaque and vary by model/provider/language', () {
    final base = TranslationMemoryCache.fingerprint(
      service: 'google',
      model: 'google',
      sourceLanguage: 'auto',
      targetLanguage: 'vi',
      text: 'private forum text',
    );
    final otherTarget = TranslationMemoryCache.fingerprint(
      service: 'google',
      model: 'google',
      sourceLanguage: 'auto',
      targetLanguage: 'en',
      text: 'private forum text',
    );
    expect(base, isNot(contains('private forum text')));
    expect(otherTarget, isNot(base));
  });

  test('stores only complete non-empty values and supports clearing', () {
    final key = TranslationMemoryCache.fingerprint(
      service: 'ai:provider',
      model: 'model',
      sourceLanguage: 'auto',
      targetLanguage: 'vi',
      text: 'hello',
    );
    TranslationMemoryCache.write(key, 'Xin chào');
    expect(TranslationMemoryCache.read(key), 'Xin chào');
    TranslationMemoryCache.write(key, '   ');
    expect(TranslationMemoryCache.read(key), 'Xin chào');
    TranslationMemoryCache.clear();
    expect(TranslationMemoryCache.read(key), isNull);
  });
}
