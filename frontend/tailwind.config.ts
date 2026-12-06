import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        lime: {
          DEFAULT: "#74DA00",
          dark: "#62B800",
        },
        nardo: {
          DEFAULT: "#E2E5E9",
          dark: "#CDD1D7",
          border: "#BCC1C9",
          surface: "#F0F2F5",
        },
        ink: {
          DEFAULT: "#080808",
          soft: "#141414",
          muted: "#1C1C1C",
          border: "#252525",
        },
      },
      fontFamily: {
        display: ["'Montserrat'", "sans-serif"],
        body: ["'Poppins'", "sans-serif"],
      },
      borderRadius: {
        "4xl": "2rem",
        "5xl": "2.5rem",
        "6xl": "3rem",
      },
    },
  },
  plugins: [],
};
export default config;
