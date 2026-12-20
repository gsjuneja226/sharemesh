/**
 * Pro Website Template Engine
 * ===========================
 * Renders a polished, responsive, interactive Tailwind CSS website from a
 * structured JSON blueprint (so even small 0.5B-3B local models produce
 * agency-grade websites instead of broken/ugly HTML).
 */

const ACCENTS = {
  indigo: {
    btn: 'bg-indigo-600 hover:bg-indigo-500 shadow-indigo-500/25',
    text: 'text-indigo-400',
    badge: 'bg-indigo-500/10 text-indigo-300 border-indigo-500/20',
    glow: 'from-indigo-500/20 via-purple-500/10 to-transparent',
    ring: 'focus:border-indigo-500 border-indigo-500/40',
  },
  emerald: {
    btn: 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-500/25',
    text: 'text-emerald-400',
    badge: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20',
    glow: 'from-emerald-500/20 via-teal-500/10 to-transparent',
    ring: 'focus:border-emerald-500 border-emerald-500/40',
  },
  rose: {
    btn: 'bg-rose-600 hover:bg-rose-500 shadow-rose-500/25',
    text: 'text-rose-400',
    badge: 'bg-rose-500/10 text-rose-300 border-rose-500/20',
    glow: 'from-rose-500/20 via-orange-500/10 to-transparent',
    ring: 'focus:border-rose-500 border-rose-500/40',
  },
  amber: {
    btn: 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-amber-500/25',
    text: 'text-amber-400',
    badge: 'bg-amber-500/10 text-amber-300 border-amber-500/20',
    glow: 'from-amber-500/20 via-orange-500/10 to-transparent',
    ring: 'focus:border-amber-500 border-amber-500/40',
  },
  cyan: {
    btn: 'bg-cyan-600 hover:bg-cyan-500 shadow-cyan-500/25',
    text: 'text-cyan-400',
    badge: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/20',
    glow: 'from-cyan-500/20 via-blue-500/10 to-transparent',
    ring: 'focus:border-cyan-500 border-cyan-500/40',
  },
}

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

/**
 * Attempts to extract a JSON site blueprint from an LLM response.
 */
export function tryParseSiteSpec(text) {
  if (!text) return null
  const fence = text.match(/```(?:json)?\s*\r?\n([\s\S]*?)```/i)
  const candidates = []
  if (fence && fence[1]) candidates.push(fence[1].trim())
  const braceStart = text.indexOf('{')
  const braceEnd = text.lastIndexOf('}')
  if (braceStart !== -1 && braceEnd > braceStart) {
    candidates.push(text.slice(braceStart, braceEnd + 1))
  }
  for (const raw of candidates) {
    try {
      const obj = JSON.parse(raw)
      if (obj && (obj.brand || obj.heroTitle || obj.features)) {
        return obj
      }
    } catch {
      // ignore
    }
  }
  return null
}

export function buildProWebsiteHtml(spec = {}) {
  const accent = ACCENTS[(spec.accent || '').toLowerCase()] || ACCENTS.indigo
  const brand = esc(spec.brand || 'NovaStudio')
  const badge = esc(spec.badge || 'Next-Gen Platform')
  const heroTitle = esc(spec.heroTitle || 'Build Something Extraordinary Today')
  const heroSubtitle = esc(
    spec.heroSubtitle ||
      'Everything you need to launch faster, delight your customers, and scale effortlessly.'
  )
  const ctaText = esc(spec.ctaText || 'Get Started Free')
  const secondaryCta = esc(spec.secondaryCta || 'Explore Features')

  const stats = Array.isArray(spec.stats) && spec.stats.length
    ? spec.stats.slice(0, 3)
    : [
        { value: '10k+', label: 'Active Members' },
        { value: '99.9%', label: 'Satisfaction' },
        { value: '24/7', label: 'Expert Support' },
      ]

  const features = Array.isArray(spec.features) && spec.features.length
    ? spec.features.slice(0, 6)
    : [
        { title: 'Fast & Modern', desc: 'Engineered from the ground up for speed, clarity, and effortless daily use.' },
        { title: 'Tailored Experience', desc: 'Adaptive workflows and personalized insights built around your goals.' },
        { title: 'Reliable & Secure', desc: 'Enterprise-grade reliability with transparent pricing and zero surprises.' },
      ]

  const plans = Array.isArray(spec.pricing) && spec.pricing.length
    ? spec.pricing.slice(0, 3)
    : [
        { name: 'Starter', price: '$19', perks: ['Core access', 'Community support', 'Weekly updates'] },
        { name: 'Pro', price: '$49', perks: ['Everything in Starter', 'Priority coaching', 'Unlimited access'], featured: true },
        { name: 'Team', price: '$99', perks: ['Up to 10 members', 'Dedicated manager', 'Custom analytics'] },
      ]

  const faqs = Array.isArray(spec.faq) && spec.faq.length
    ? spec.faq.slice(0, 4)
    : [
        { q: 'How do I get started?', a: 'Click Get Started above to create your account in under 60 seconds.' },
        { q: 'Can I cancel or switch plans anytime?', a: 'Yes, you can upgrade, downgrade, or cancel with one click—no lock-in.' },
        { q: 'Is support included?', a: 'Every plan includes responsive support from our team.' },
      ]

  return `<!DOCTYPE html>
<html lang="en" class="scroll-smooth">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${brand}</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-slate-950 text-slate-100 antialiased selection:bg-indigo-500/30">
  <!-- Navbar -->
  <header class="sticky top-0 z-40 backdrop-blur-xl bg-slate-950/80 border-b border-slate-800/80">
    <div class="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
      <a href="#" class="flex items-center gap-2.5 font-bold text-lg tracking-tight text-white">
        <span class="w-8 h-8 rounded-lg ${accent.btn} flex items-center justify-center shadow-lg">
          <svg class="w-4 h-4 text-white" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z"/></svg>
        </span>
        ${brand}
      </a>
      <nav class="hidden md:flex items-center gap-7 text-sm text-slate-300">
        <a href="#features" class="hover:text-white transition">Features</a>
        <a href="#pricing" class="hover:text-white transition">Pricing</a>
        <a href="#faq" class="hover:text-white transition">FAQ</a>
      </nav>
      <button onclick="openModal()" class="px-4 py-2 rounded-lg text-sm font-semibold text-white shadow-lg transition ${accent.btn}">
        ${ctaText}
      </button>
    </div>
  </header>

  <!-- Hero -->
  <section class="relative overflow-hidden pt-20 pb-24">
    <div class="pointer-events-none absolute inset-0 bg-gradient-to-b ${accent.glow}"></div>
    <div class="relative max-w-5xl mx-auto px-6 text-center">
      <span class="inline-flex items-center gap-2 px-3.5 py-1 rounded-full border text-xs font-semibold mb-6 ${accent.badge}">
        <span class="w-1.5 h-1.5 rounded-full bg-current"></span>
        ${badge}
      </span>
      <h1 class="text-4xl sm:text-6xl font-extrabold tracking-tight text-white leading-[1.1]">
        ${heroTitle}
      </h1>
      <p class="mt-6 text-lg text-slate-400 max-w-2xl mx-auto leading-relaxed">
        ${heroSubtitle}
      </p>
      <div class="mt-9 flex flex-wrap items-center justify-center gap-4">
        <button onclick="openModal()" class="px-6 py-3.5 rounded-xl text-sm font-semibold text-white shadow-xl transition ${accent.btn}">
          ${ctaText}
        </button>
        <a href="#features" class="px-6 py-3.5 rounded-xl text-sm font-semibold text-slate-200 bg-slate-900 border border-slate-800 hover:border-slate-700 transition">
          ${secondaryCta}
        </a>
      </div>

      <div class="mt-14 grid grid-cols-3 gap-6 max-w-2xl mx-auto border-t border-slate-800/80 pt-8">
        ${stats
          .map(
            (s) => `
          <div>
            <div class="text-2xl sm:text-3xl font-bold text-white">${esc(s.value)}</div>
            <div class="text-xs text-slate-400 mt-1">${esc(s.label)}</div>
          </div>`
          )
          .join('')}
      </div>
    </div>
  </section>

  <!-- Features -->
  <section id="features" class="py-20 border-t border-slate-900">
    <div class="max-w-6xl mx-auto px-6">
      <div class="text-center mb-12">
        <h2 class="text-3xl font-bold text-white">Why Choose ${brand}</h2>
        <p class="text-slate-400 mt-2 text-sm">Designed for performance, simplicity, and real results.</p>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
        ${features
          .map(
            (f) => `
          <div class="p-6 rounded-2xl bg-slate-900/70 border border-slate-800 hover:border-slate-700 transition">
            <div class="w-10 h-10 rounded-xl bg-slate-800 flex items-center justify-center mb-4 ${accent.text}">
              <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>
            </div>
            <h3 class="text-lg font-semibold text-white">${esc(f.title)}</h3>
            <p class="text-sm text-slate-400 mt-2 leading-relaxed">${esc(f.desc)}</p>
          </div>`
          )
          .join('')}
      </div>
    </div>
  </section>

  <!-- Pricing -->
  <section id="pricing" class="py-20 border-t border-slate-900 bg-slate-900/30">
    <div class="max-w-6xl mx-auto px-6">
      <div class="text-center mb-12">
        <h2 class="text-3xl font-bold text-white">Simple, Transparent Plans</h2>
        <p class="text-slate-400 mt-2 text-sm">Start small and scale whenever you are ready.</p>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
        ${plans
          .map(
            (p, idx) => `
          <div class="p-7 rounded-2xl border flex flex-col justify-between ${
            p.featured || idx === 1
              ? `bg-slate-900 ${accent.ring} shadow-2xl`
              : 'bg-slate-950 border-slate-800'
          }">
            <div>
              <div class="text-sm font-semibold ${p.featured || idx === 1 ? accent.text : 'text-slate-400'}">${esc(p.name)}</div>
              <div class="mt-3 text-4xl font-extrabold text-white">${esc(p.price)}<span class="text-sm font-normal text-slate-400">/mo</span></div>
              <ul class="mt-6 space-y-3 text-sm text-slate-300">
                ${(p.perks || [])
                  .map(
                    (perk) => `<li class="flex items-center gap-2"><span class="${accent.text}">✓</span> ${esc(perk)}</li>`
                  )
                  .join('')}
              </ul>
            </div>
            <button onclick="openModal('${esc(p.name)}')" class="mt-8 w-full py-2.5 rounded-xl text-sm font-semibold transition ${
              p.featured || idx === 1
                ? `text-white ${accent.btn}`
                : 'bg-slate-800 hover:bg-slate-700 text-white'
            }">Choose ${esc(p.name)}</button>
          </div>`
          )
          .join('')}
      </div>
    </div>
  </section>

  <!-- FAQ -->
  <section id="faq" class="py-20 border-t border-slate-900">
    <div class="max-w-3xl mx-auto px-6">
      <h2 class="text-3xl font-bold text-white text-center mb-10">Frequently Asked Questions</h2>
      <div class="space-y-3">
        ${faqs
          .map(
            (item, i) => `
          <div class="rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden">
            <button onclick="toggleFaq(${i})" class="w-full px-5 py-4 text-left flex items-center justify-between font-medium text-white text-sm">
              <span>${esc(item.q)}</span>
              <span id="faq-icon-${i}" class="text-slate-400">+</span>
            </button>
            <div id="faq-body-${i}" class="hidden px-5 pb-4 text-sm text-slate-400 leading-relaxed">
              ${esc(item.a)}
            </div>
          </div>`
          )
          .join('')}
      </div>
    </div>
  </section>

  <!-- Footer -->
  <footer class="border-t border-slate-900 py-10 text-center text-xs text-slate-500">
    © ${new Date().getFullYear()} ${brand}. Built with CampuShare AI.
  </footer>

  <!-- Interactive Signup Modal -->
  <div id="modal" class="hidden fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
    <div class="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl">
      <div class="flex items-center justify-between mb-4">
        <h3 id="modal-title" class="text-lg font-bold text-white">Join ${brand}</h3>
        <button onclick="closeModal()" class="text-slate-400 hover:text-white">✕</button>
      </div>
      <form onsubmit="submitForm(event)" class="space-y-4">
        <input required placeholder="Your Name" class="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-indigo-500" />
        <input required type="email" placeholder="you@example.com" class="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-indigo-500" />
        <button type="submit" class="w-full py-2.5 rounded-lg text-sm font-semibold text-white ${accent.btn}">Continue</button>
      </form>
      <p id="modal-msg" class="hidden mt-3 text-xs text-emerald-400 text-center font-medium">Thanks! We'll be in touch shortly.</p>
    </div>
  </div>

  <script>
    function toggleFaq(i) {
      const el = document.getElementById('faq-body-' + i);
      const icon = document.getElementById('faq-icon-' + i);
      el.classList.toggle('hidden');
      icon.textContent = el.classList.contains('hidden') ? '+' : '−';
    }
    function openModal(plan) {
      document.getElementById('modal-title').textContent = plan ? 'Start ' + plan + ' Plan' : 'Join ${brand}';
      document.getElementById('modal-msg').classList.add('hidden');
      document.getElementById('modal').classList.remove('hidden');
    }
    function closeModal() {
      document.getElementById('modal').classList.add('hidden');
    }
    function submitForm(e) {
      e.preventDefault();
      document.getElementById('modal-msg').classList.remove('hidden');
      setTimeout(closeModal, 1200);
    }
  </script>
</body>
</html>`
}
