// Debug version picker: every past version of the touch effect, to compare them side by side
(() => {
  const list = [["now","current: sand / old / silk (locked)"],["1","original (was already broken)"],["2","first real physics, one hand"],["3","two hands"],["4","smooth strokes"],["5","solid hands + depth + webcam bg"],["6","+ panel"],["7","first sand"],["8","sand, no hole, swirl heal, spring option"],["9","sand / old / silk"],["10","shared engine (the one you disliked)"]]
  const base = document.currentScript.src.replace(/versions\.js.*$/, '')
  const m = location.pathname.match(/\/v\/(\d+)\//), cur = m ? m[1] : 'now'
  const box = document.createElement('div')
  box.style.cssText = 'position:fixed;left:10px;top:10px;z-index:99;font:12px ui-monospace,monospace;color:#dfe9ff;background:#1b1d22ee;border:1px solid #ffffff26;border-radius:8px;padding:6px 8px;display:flex;gap:6px;align-items:center'
  const sel = document.createElement('select')
  sel.style.cssText = 'font:inherit;background:#2a2d33;color:#fff;border:1px solid #ffffff33;border-radius:5px;padding:3px;max-width:62vw'
  for (const [v, label] of list) sel.append(new Option((v === 'now' ? 'now' : 'v' + v) + ' · ' + label, v))
  sel.value = cur
  sel.onchange = () => (location.href = base + (sel.value === 'now' ? '' : 'v/' + sel.value + '/') + 'index.html')
  box.append('Text version', sel)
  document.body.append(box)
})()
