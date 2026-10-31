/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Modern, refined light canvas tokens
        brand: {
          50: '#EEF2FF',
          100: '#E0E7FF',
          200: '#C7D2FE',
          300: '#A5B4FC',
          400: '#818CF8',
          500: '#6366F1',
          600: '#4F46E5',
          700: '#4338CA',
          800: '#3730A3',
          900: '#312E81',
          DEFAULT: '#4F46E5',
        },
        surface: {
          subtle: '#F8FAFC',
          DEFAULT: '#FFFFFF',
          raised: '#FFFFFF',
          sunken: '#F1F5F9',
          border: '#E2E8F0',
          'border-subtle': '#F1F5F9',
          'border-strong': '#CBD5E1',
        },
        slate: {
          850: '#151F32',
        },
        status: {
          queuedBg: '#F1F5F9',
          queuedText: '#475569',
          dispatchedBg: '#EFF6FF',
          dispatchedText: '#1D4ED8',
          runningBg: '#FEF3C7',
          runningText: '#B45309',
          doneBg: '#ECFDF5',
          doneText: '#047857',
          failedBg: '#FEF2F2',
          failedText: '#B91C1C',
          expiredBg: '#F3F4F6',
          expiredText: '#4B5563',
        },
      },
      fontFamily: {
        sans: [
          'Inter',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'sans-serif',
        ],
        mono: [
          '"JetBrains Mono"',
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'Monaco',
          'Consolas',
          'monospace',
        ],
      },
      boxShadow: {
        subtle: '0 1px 2px 0 rgb(0 0 0 / 0.04)',
        card: '0 1px 3px 0 rgb(0 0 0 / 0.06), 0 1px 2px -1px rgb(0 0 0 / 0.04)',
        'card-hover': '0 8px 24px -4px rgb(0 0 0 / 0.08), 0 2px 6px -2px rgb(0 0 0 / 0.04)',
        popover: '0 10px 30px -4px rgb(0 0 0 / 0.1), 0 4px 10px -2px rgb(0 0 0 / 0.05)',
      },
      backgroundImage: {
        'dot-grid': 'radial-gradient(#CBD5E1 1px, transparent 1px)',
      },
    },
  },
  plugins: [],
}
