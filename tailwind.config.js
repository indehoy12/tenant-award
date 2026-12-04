/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Palet dari undangan: biru navy (#03194a) dan emas
        brand: { 50: '#eef3fb', 100: '#dbe5f6', 200: '#b8cbed', 300: '#8aa8de', 400: '#5a80c9', 500: '#3a5fae', 600: '#1d3f8f', 700: '#15316f', 800: '#0b2559', 900: '#03194a' },
        gold: { 100: '#fbf0d0', 200: '#f5e1a4', 300: '#eccb72', 400: '#dfb04a', 500: '#c99a3d', 600: '#a87a26', 700: '#85601c' },
      },
      fontFamily: {
        sans: ['Bahnschrift', 'Inter', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'Roboto', 'sans-serif'],
        display: ['"Times New Roman"', 'Times', '"Liberation Serif"', 'Georgia', 'serif'],
      },
    },
  },
  plugins: [],
}
