import { strict as assert } from 'node:assert';
const { translations, patternRules } = await import('../client/translations.ts');
const { customIconLabels } = await import('../client/custom-icons.ts');

const translate = (text: string): string => {
  const exact = translations[text];
  if (exact !== undefined) return exact;
  const edge = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  if (edge && edge[2] !== text) {
    const core = translations[edge[2]];
    if (core !== undefined) return edge[1] + core + edge[3];
    for (const rule of patternRules) {
      const match = rule.pattern.exec(edge[2]);
      if (match) return edge[1] + rule.format(match) + edge[3];
    }
  }
  for (const rule of patternRules) {
    const match = rule.pattern.exec(text);
    if (match) return rule.format(match);
  }
  return text;
};

assert.equal(translations['设置'], 'Settings');
assert.equal(translations['语言'], 'Language');
assert.equal(translations['外观'], 'Appearance');
assert.equal(customIconLabels['openai-diamond'], 'CLI Proxy API');
assert.equal(customIconLabels['pirate-skull'], '𝑻𝑮𝑵𝑬𝑿');
assert.equal(translate('删除 tgnex？依赖此供应商的模型将失去此入口。'), 'Delete tgnex? Models using this provider will lose this endpoint.');
assert.equal(translate('加载更多 · 20/100'), 'Load more · 20/100');
assert.equal(translate('策略：智能 · 总耗时 1.25 s · 首 Token 0.03 s · 输出 20 tokens'), 'Strategy: Smart · Total 1.25 s · First token 0.03 s · Output 20 tokens');
assert.equal(translate('3 个模型 · 5 条最近请求 · 五种 API'), '3 models · 5 recent requests · five APIs');
assert.equal(translate('输入 10 · 输出 20 · 缓存读取 30 · 写入 4'), 'Input 10 · Output 20 · Cache read 30 · Cache write 4');
assert.equal(translate('输入 0 · 输出 0　—'), 'Input 0 · Output 0 —');
assert.equal(translate('已自动永久删除 2 个超过 3 天的回收站条目'), 'Auto-deleted 2 trash items older than 3 days');
assert.equal(translate('时段 1 开始'), 'Window 1 start');
assert.equal(translate('☑ 周一'), '☑ Mon');
assert.equal(translate('Unknown English text'), 'Unknown English text');

console.log('PASS i18n: dictionary, patterns and custom icon labels');
