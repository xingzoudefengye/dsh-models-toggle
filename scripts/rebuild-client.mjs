// 以官方 dsh-client-ui-settings-models 的 lib/client.js 为基线，重建 dsh-models-toggle 的客户端副本。
//
// 做四件事：
//  1. CSS：在 modelRow 规则后插入开关样式（类名前缀自动取基线里的前缀）
//  2. 类映射：补 modelSwitch / modelSwitchTrack / modelSwitchThumb
//  3. ModelRow：在「删除模型」按钮前插入 role="switch" 的开关（仅 showEnabledToggle 时）
//  4. 渲染处传 showEnabledToggle: true、文案 disableModel/enableModel、插件 id 改名
import fs from 'node:fs'
import path from 'node:path'

const [baselinePath, outPath] = process.argv.slice(2)
if (!baselinePath || !outPath) {
  console.error('用法: node rebuild-client.mjs <官方 client.js> <输出 client.js>')
  process.exit(1)
}

let src = fs.readFileSync(baselinePath, 'utf8')
const failures = []
const ok = (msg) => console.log(`✓ ${msg}`)
const bad = (msg) => { failures.push(msg); console.log(`✗ ${msg}`) }

// 1. 探测类名前缀（形如 zGbnIq_）
const prefixMatch = src.match(/\.([A-Za-z0-9_]{6,10})_modelRow\{/)
if (!prefixMatch) { bad('找不到 modelRow 的类名前缀'); }
const prefix = prefixMatch?.[1] ?? ''
if (prefix) ok(`类名前缀 = ${prefix}_`)

// 2. 插入开关 CSS（紧跟 modelRow 规则之后）
const cssBlock =
  `.${prefix}_modelSwitch{box-sizing:border-box;border-radius:var(--dsw-radius-sm);height:28px;` +
  `color:var(--dsw-alias-label-tertiary);cursor:pointer;background:0 0;border:none;` +
  `justify-content:center;align-items:center;padding:0 4px;display:inline-flex}` +
  `.${prefix}_modelSwitch:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}` +
  `.${prefix}_modelSwitch:focus-visible{box-shadow:0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline:none}` +
  `.${prefix}_modelSwitch:disabled{cursor:default;opacity:.4}` +
  `.${prefix}_modelSwitchTrack{background:var(--dsw-alias-border-l2);width:34px;height:20px;` +
  `transition:background-color .12s var(--ds-ease-in-out);border-radius:10px;flex:none;display:inline-block;position:relative}` +
  `.${prefix}_modelSwitchTrack[data-on=true]{background:var(--dsw-alias-state-success-primary)}` +
  `.${prefix}_modelSwitchThumb{background:#fff;width:14px;height:14px;transition:transform .12s var(--ds-ease-in-out);` +
  `border-radius:50%;position:absolute;top:3px;left:3px}` +
  `.${prefix}_modelSwitchTrack[data-on=true] .${prefix}_modelSwitchThumb{transform:translate(14px)}` +
  // 开关多占一列：按官方布局「ID 1fr / 名称 1fr / 箭头 28px / 开关 auto / 删除 28px」，
  // 折叠态 modelSummary 跨前两列（1/3），不能多塞前置 auto 列，否则名称被挤窄、中间留白
  `.${prefix}_modelRow[data-enabled-toggle]{grid-template-columns:minmax(0,1fr) minmax(0,1fr) 28px auto 28px}` +
  `@container ${prefix}_model-row (width<=440px){.${prefix}_modelRow[data-enabled-toggle]{grid-template-columns:minmax(0,1fr) 28px auto 28px}}` +
  // 输入框行改为由左侧手柄拖拽排序：手柄常显、可点，左侧留出位置
  // 这条覆盖必须压过后面的原始 modelGrip 规则（同类优先级但更靠后），所以多带一层父类
  `.${prefix}_modelEntry>.${prefix}_modelGrip{opacity:1;pointer-events:auto;cursor:grab}` +
  `.${prefix}_modelGrip:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px;border-radius:4px}` +
  `.${prefix}_modelEntry:has(>.${prefix}_modelGrip) .${prefix}_modelRow{padding-left:16px}`

if (prefix) {
  const anchor = `.${prefix}_modelRow{`
  const at = src.indexOf(anchor)
  if (at < 0) bad('CSS 中找不到 modelRow 规则')
  else {
    const close = src.indexOf('}', at) + 1
    src = `${src.slice(0, close)}${cssBlock}${src.slice(close)}`
    ok('已插入开关 CSS')
  }
}

// 3. 类映射补三个键（插在 "modelRow": `...` 之后）
{
  const keyRe = new RegExp(('"modelRow":`' + prefix + '_modelRow`,').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const at = src.search(keyRe)
  if (at < 0) bad('类映射里找不到 modelRow')
  else {
    const matched = src.match(keyRe)[0]
    const insert =
      `"modelRow":\`${prefix}_modelRow\`,` +
      `"modelSwitch":\`${prefix}_modelSwitch\`,` +
      `"modelSwitchThumb":\`${prefix}_modelSwitchThumb\`,` +
      `"modelSwitchTrack":\`${prefix}_modelSwitchTrack\`,`
    src = src.slice(0, at) + insert + src.slice(at + matched.length)
    ok('已在类映射补三个开关类名')
  }
}

// 4. ModelRow：在「删除模型」按钮前插入开关
{
  // 用 removeModel 的 aria-label 定位真正的「删除模型」按钮（推理档位的删除按钮用的是别的文案）
  const removeModelIdx = src.indexOf('${t(`removeModel`)}')
  if (removeModelIdx < 0) bad('找不到 removeModel 文案渲染处，无法插入开关')
  else {
    // 回退到该 button 的起始 ("(0,react_jsx_runtime.jsx)(`button`,{")
    const jsxStart = src.lastIndexOf('(0,react_jsx_runtime.jsx)(`button`,{', removeModelIdx)
    if (jsxStart < 0) bad('找不到删除按钮的 JSX 起点')
    else {
      const toggle =
        'props.showEnabledToggle===!0?(0,react_jsx_runtime.jsxs)(`button`,{' +
        'type:`button`,' +
        'className:ModelsSection_module_css_default[`modelSwitch`],' +
        'role:`switch`,' +
        '"aria-checked":model.disabled!==!0,' +
        'disabled,' +
        'title:t(model.disabled===!0?`enableModel`:`disableModel`),' +
        '"aria-label":`${t(model.disabled===!0?`enableModel`:`disableModel`)} ${String(position)}`,' +
        'onClick:()=>{const next={...model};if(model.disabled===!0)delete next.disabled;else next.disabled=!0;props.onChange(next)},' +
        'children:(0,react_jsx_runtime.jsx)(`span`,{' +
        'className:ModelsSection_module_css_default[`modelSwitchTrack`],' +
        '"data-on":model.disabled!==!0?!0:void 0,' +
        '"aria-hidden":`true`,' +
        'children:(0,react_jsx_runtime.jsx)(`span`,{className:ModelsSection_module_css_default[`modelSwitchThumb`]})})}) : null,'
      src = `${src.slice(0, jsxStart)}${toggle}${src.slice(jsxStart)}`
      ok('已在 ModelRow 插入启用开关')
    }
  }
}

// 5. 给 pi-ai 的 ModelListEditor 行传 showEnabledToggle
{
  const at = src.indexOf('inputField:`input`')
  if (at < 0) bad('找不到 inputField:`input`，无法传 showEnabledToggle')
  else {
    const after = src.indexOf(',', at) + 1
    src = `${src.slice(0, after)}showEnabledToggle:!0,${src.slice(after)}`
    ok('已为 pi-ai 模型行传 showEnabledToggle')
  }
}

// 5b. 被禁用的行整行置灰（与旧副本一致的视觉反馈）
{
  const anchor = 'className:ModelsSection_module_css_default[`modelEntry`],'
  const at = src.indexOf(anchor)
  if (at < 0) bad('找不到 modelEntry 的 className，无法加置灰样式')
  else {
    const insert = 'style:model.disabled===!0?{opacity:.55}:void 0,'
    src = `${src.slice(0, at + anchor.length)}${insert}${src.slice(at + anchor.length)}`
    ok('已为被禁用的模型行加置灰样式')
  }
}

// 5c. 给 modelRow 打上「有开关」标记，供 CSS 选择附加列
{
  const anchor = '"data-expanded":props.expanded||void 0,'
  const at = src.indexOf(anchor)
  if (at < 0) bad('找不到 modelRow 的 data-expanded，无法加开关标记')
  else {
    const insert = '"data-enabled-toggle":props.showEnabledToggle===!0?!0:void 0,'
    src = `${src.slice(0, at)}${insert}${src.slice(at)}`
    ok('已为带开关的 modelRow 加 data-enabled-toggle 标记')
  }
}

// 5d. 折叠摘要里显示名与模型 ID 相同时不再重复显示一遍（配置里 name 常写成 id）
{
  const anchor = 'name.length===0?null:'
  const at = src.indexOf(anchor)
  if (at < 0) bad('找不到摘要里的显示名渲染，无法去重')
  else if (src.indexOf(anchor, at + anchor.length) >= 0) bad('摘要显示名锚点出现多次，无法安全去重')
  else {
    src = `${src.slice(0, at)}name.length===0||name===id?null:${src.slice(at + anchor.length)}`
    ok('已让折叠摘要在显示名与 ID 相同时去重')
  }
  // 显示名用全角括号包起来，与主色的模型 ID 明显区分
  const nameAnchor = 'modelSummaryName`],children:name'
  const nameAt = src.indexOf(nameAnchor)
  if (nameAt < 0) bad('找不到摘要里显示名的 children，无法加括号区分')
  else {
    src = `${src.slice(0, nameAt)}modelSummaryName\`],children:\`（\${name}）\`${src.slice(nameAt + nameAnchor.length)}`
    ok('已给折叠摘要的显示名加括号区分')
  }
}

// 5e. 不采用 0.3.0 的折叠摘要：折叠态也直接显示 ID / 名称两个输入框（旧版样式），
//     箭头只负责展开高级项；拖拽排序改由左侧常显的手柄发起，避免在输入框里拖动选字时误触
{
  const anchor = 'children:[props.expanded?'
  const at = src.indexOf(anchor)
  if (at < 0) bad('找不到 ModelRow 的折叠/展开分支，无法恢复双输入框')
  else if (src.indexOf(anchor, at + anchor.length) >= 0) bad('ModelRow 折叠/展开锚点出现多次，无法安全替换')
  else {
    src = `${src.slice(0, at)}children:[!0?${src.slice(at + anchor.length)}`
    ok('已让模型行始终显示 ID / 名称两个输入框（旧版样式）')
  }
  // 行本身不再整个可拖（否则在输入框上拖动会误触发排序），拖拽事件仍由行上的 onDragStart 冒泡处理
  const rowDragAnchor = 'draggable:draggable||void 0,onDragStart:'
  const rowDragAt = src.indexOf(rowDragAnchor)
  if (rowDragAt < 0) bad('找不到模型行的 draggable 属性')
  else if (src.indexOf(rowDragAnchor, rowDragAt + rowDragAnchor.length) >= 0) bad('模型行 draggable 属性出现多次，无法安全替换')
  else {
    src = `${src.slice(0, rowDragAt)}draggable:void 0,onDragStart:${src.slice(rowDragAt + rowDragAnchor.length)}`
    ok('已把模型行的拖拽源从整行改为手柄')
  }
  const gripAnchor = 'className:ModelsSection_module_css_default[`modelGrip`],"aria-hidden":`true`,'
  const gripAt = src.indexOf(gripAnchor)
  if (gripAt < 0) bad('找不到 modelGrip 手柄，无法绑定拖拽')
  else {
    src = `${src.slice(0, gripAt + gripAnchor.length)}draggable:draggable||void 0,${src.slice(gripAt + gripAnchor.length)}`
    ok('已给左侧手柄绑定拖拽')
  }
}

// 5f. 0.3.0 的模型行删了旧版「手柄上下方向键移动」；把 onMove 接回 order 与手柄
{
  const orderAnchor = 'move(from,insertion>from?insertion-1:insertion);endDrag()}}})),listOpen'
  const at = src.indexOf(orderAnchor)
  if (at < 0) bad('找不到 useModelRows 的 order.onDrop，无法接回键盘排序')
  else if (src.indexOf(orderAnchor, at + orderAnchor.length) >= 0) bad('order.onDrop 锚点出现多次，无法安全接回键盘排序')
  else {
    const insert = ',onMove:offset=>{const to=index+offset;if(to<0||to>=rows.length)return;move(index,to)}'
    const closeAt = at + orderAnchor.indexOf('}}})),listOpen') + 1
    src = `${src.slice(0, closeAt)}${insert}${src.slice(closeAt)}`
    ok('已为模型行 order 接回 onMove（带首尾边界保护）')
  }

  const gripAt = src.indexOf('className:ModelsSection_module_css_default[`modelGrip`]')
  const hiddenAnchor = '"aria-hidden":`true`,'
  const hiddenAt = src.indexOf(hiddenAnchor, gripAt)
  if (gripAt < 0 || hiddenAt < 0) bad('找不到 modelGrip 的 aria-hidden，无法加键盘排序')
  else {
    const keyHandler =
      'role:`button`,tabIndex:0,' +
      '"aria-label":`${t(`reorderModel`)} ${String(position)}`,' +
      '"aria-keyshortcuts":`ArrowUp ArrowDown`,' +
      '"aria-description":t(`reorderModelHelp`),' +
      'onKeyDown:event=>{if(event.key!==`ArrowUp`&&event.key!==`ArrowDown`)return;event.preventDefault();event.stopPropagation();props.order.onMove(event.key===`ArrowUp`?-1:1)},'
    src = `${src.slice(0, hiddenAt)}${keyHandler}${src.slice(hiddenAt + hiddenAnchor.length)}`
    ok('已给左侧手柄加 role=button、tabIndex 与上下方向键排序')
  }
}

// 6. 文案（新版 bundle 用反引号模板字符串；两版写法都兼容）
{
  const quote = src.includes('removeModel:`Delete model`') ? '`' : '"'
  const i18n = [
    [`removeModel:${quote}Delete model${quote}`, `disableModel:${quote}Hide from selector${quote},enableModel:${quote}Show in selector${quote}`],
    [`removeModel:${quote}删除模型${quote}`, `disableModel:${quote}在选择器中隐藏${quote},enableModel:${quote}在选择器中显示${quote}`],
  ]
  let added = 0
  for (const [anchor, insert] of i18n) {
    const at = src.indexOf(anchor)
    if (at < 0) { console.log(`  跳过文案锚点（未找到）: ${anchor}`); continue }
    src = `${src.slice(0, at + anchor.length)},${insert}${src.slice(at + anchor.length)}`
    added += 1
  }
  if (added > 0) ok(`已补 ${added} 处开关文案（引号=${quote}）`)
  else bad('未补任何开关文案')

  // 手柄的可访问名称与说明用旧版官方文案（0.3.0 把这两个键删了）
  for (const [anchor, insert] of [
    [`removeModel:${quote}Delete model${quote}`, `reorderModel:${quote}Reorder model${quote},reorderModelHelp:${quote}Drag to reorder, or use the up and down arrow keys.${quote}`],
    [`removeModel:${quote}删除模型${quote}`, `reorderModel:${quote}调整模型顺序${quote},reorderModelHelp:${quote}拖动排序，或使用上下方向键调整顺序。${quote}`],
  ]) {
    if (src.includes(insert)) continue
    const at = src.indexOf(anchor)
    if (at < 0) bad(`找不到排序文案锚点 ${anchor}`)
    else src = `${src.slice(0, at + anchor.length)},${insert}${src.slice(at + anchor.length)}`
  }
}

// 7. 插件 id
{
  const before = src
  for (const q of ['`', '"']) {
    const from = `id:${q}@deepseek-ai/dsh-client-ui-settings-models${q}`
    const to = `id:${q}dsh-models-toggle${q}`
    if (src.includes(from)) { src = src.replace(from, to); break }
  }
  if (src === before) bad('未替换客户端插件 id')
  else ok('已将插件 id 改为 dsh-models-toggle')
}

fs.mkdirSync(path.dirname(outPath), { recursive: true })
fs.writeFileSync(outPath, src)
console.log(`\n写入 ${outPath} (${src.length} 字节)`)

if (failures.length > 0) {
  console.log(`\n有 ${failures.length} 项失败，副本可能不完整：`)
  for (const f of failures) console.log(`  - ${f}`)
  process.exit(1)
}
console.log('\n全部补丁点应用成功')
