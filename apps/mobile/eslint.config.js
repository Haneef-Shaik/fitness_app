const { defineConfig } = require('eslint/config');
const expo = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expo,
  { ignores: ['dist/**', 'dist-native/**', 'dist-verified/**', 'coverage/**', '.expo/**'] },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/theme/**', 'src/**/__tests__/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'Literal[value=/^(#[a-fA-F0-9]{3,8}|rgba?\\(|hsla?\\()/]',
          message: 'Use semantic theme colors. Define palette values in src/theme/themes/.',
        },
        {
          // Plain, quoted-key, template, negative, as/satisfies, conditional (one level nested) and
          // fallback literals (DS-2 typography guard).
          selector: [
            'Property[key.name=/^(fontSize|lineHeight|fontFamily|fontWeight|letterSpacing|borderRadius)$/] > Literal',
            'Property[key.value=/^(fontSize|lineHeight|fontFamily|fontWeight|letterSpacing|borderRadius)$/] > Literal.value',
            'Property[key.name=/^(fontSize|lineHeight|fontFamily|fontWeight|letterSpacing)$/] > TemplateLiteral',
            'Property[key.name=/^(fontSize|lineHeight|fontFamily|fontWeight|letterSpacing)$/] > :matches(UnaryExpression, TSAsExpression, TSSatisfiesExpression) > Literal',
            'Property[key.name=/^(fontSize|lineHeight|fontFamily|fontWeight|letterSpacing)$/] > :matches(ConditionalExpression, LogicalExpression) > Literal',
            'Property[key.name=/^(fontSize|lineHeight|fontFamily|fontWeight|letterSpacing)$/] > :matches(ConditionalExpression, LogicalExpression) > :matches(ConditionalExpression, LogicalExpression) > Literal',
          ].join(', '),
          message: 'Use the shared typography or radius tokens from useTheme().',
        },
      ],
    },
  },
  // DS-1 colour guard: every colour in src/ comes from a theme role; only src/theme/themes/ and tests are exempt.
  require('./scripts/lint-rules/no-literal-color.cjs').colorGuardConfig(),
]);
