import { renderChatMarkdown } from '../apps/desktop/src/renderer/src/agent/markdown.ts'

let failed = 0
const chk = (name, ok) => {
  if (!ok) {
    failed += 1
    console.log('FAIL', name)
  }
}

const list = renderChatMarkdown('要点：\n\n- 一\n- **二**')
chk('列表', list.includes('<ul>') && list.includes('<strong>二</strong>'))
chk('换行保留', renderChatMarkdown('第一行\n第二行').includes('<br>'))
const code = renderChatMarkdown('```python\nprint(1 < 2)\n```')
chk('代码块', code.includes('<pre><code class="language-python">') && code.includes('1 &lt; 2'))
chk('行内公式', renderChatMarkdown('能量 $E=mc^2$ 守恒').includes('class="katex"'))
chk('块公式', renderChatMarkdown('$$\n\\frac{a}{b}\n$$').includes('katex-display'))
chk('价格不是公式', !renderChatMarkdown('花了 $5 和 $10').includes('katex'))
chk('坏公式不报错', renderChatMarkdown('$\\frac{$').length > 0)
const raw = renderChatMarkdown('<img src=x onerror=alert(1)> 和 <script>alert(1)</script>')
chk('原始 HTML 转义', !raw.includes('<img') && !raw.includes('<script'))
const bad = renderChatMarkdown('[点我](javascript:alert(1))')
chk('危险链接去掉', !bad.includes('href') && bad.includes('点我'))
const good = renderChatMarkdown('[文档](https://example.com)')
chk('外链新窗口', good.includes('href="https://example.com"') && good.includes('target="_blank"'))
chk('图片只留文字', !renderChatMarkdown('![图](https://example.com/a.png)').includes('<img'))
chk('表格', renderChatMarkdown('| a | b |\n|---|---|\n| 1 | 2 |').includes('<table>'))

console.log(failed === 0 ? 'all good' : `${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
