// Type picker: the effect types to choose from (each is its own build under v/<n>/)
(() => {
  const list = [["6","1 · classic"],["now","2 · sand / old / silk"]]
  const base = document.currentScript.src.replace(/versions\.js.*$/, '')
  const m = location.pathname.match(/\/v\/(\d+)\//), cur = m ? m[1] : 'now'
  const box = document.createElement('div')
  box.style.cssText = 'position:fixed;left:10px;top:10px;z-index:99;font:12px ui-monospace,monospace;color:#dfe9ff;background:#1b1d22ee;border:1px solid #ffffff26;border-radius:8px;padding:6px 8px;display:flex;gap:6px;align-items:center'
  const sel = document.createElement('select')
  sel.style.cssText = 'font:inherit;background:#2a2d33;color:#fff;border:1px solid #ffffff33;border-radius:5px;padding:3px;max-width:62vw'
  for (const [v, label] of list) sel.append(new Option(label, v))
  sel.value = cur
  sel.onchange = () => (location.href = base + (sel.value === 'now' ? '' : 'v/' + sel.value + '/') + 'index.html')
  box.append('Text type', sel)
  document.body.append(box)
})()
