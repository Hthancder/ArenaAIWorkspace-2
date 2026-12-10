import 'package:flutter_test/flutter_test.dart';
import 'package:fluxdo/providers/ai_translation_provider.dart';

void main() {
  test('Vietnamese is a first-class translation target', () {
    expect(aiTranslationLanguages['vi'], 'Tiếng Việt');
    expect(aiTranslationLanguageLabel('vi'), 'Tiếng Việt');
  });
}
