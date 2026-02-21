/** @type {import('tailwindcss').Config} */
module.exports = {
    content: [
      "./views/**/*.ejs",
    ],
    theme: {
      extend: {
        fontFamily:{
          lato: ['Lato', 'sans-serif'],
        }
      },
    },
    plugins: [],
  }