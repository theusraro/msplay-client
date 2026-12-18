/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        primary: '#E50914',
        secondary: '#B81D24',
        dark: '#0A0A0A',
        surface: '#141414',
        elevated: '#1F1F1F',
        border: '#2A2A2A',
        muted: '#B3B3B3',
      },
      fontFamily: {
        bebas: ['"Bebas Neue"', 'cursive', 'sans-serif'],
        dm: ['"DM Sans"', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
