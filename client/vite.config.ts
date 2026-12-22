import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
})

//Vite: The engine that loads files instantly while you code and bundles them tightly when you deploy.plugins: [react()]: The specific plugin that teaches that engine how to translate React's JSX and keep your states alive while you make code changes.


/*
Why do we need plugins: [react()]? cause, Vite is generic. It doesn't actually know what React is; it just looks at text files. The react() plugin teaches 
Vite how to handle React-specific tools. It performs two critical jobs:Job A: The Translator (JSX to JS)Browsers do not natively understand JSX code like 
<div><App /></div> or <button onClick={...}>. They only understand standard JavaScript objects.The react() plugin intercepts your .tsx files as the browser requests 
them and instantly compiles them behind the scenes into standard React.createElement() functions that the browser can execute.Job B: Fast Refresh (The Developer Lifesaver)Without 
this plugin, if you change the background color of a button from blue to red in your code and save the file, the browser would have to do a full page refresh to show the change. 
A full refresh wipes out your React useState memory, logging you out or resetting your open forms.The react() plugin enables Hot Module Replacement (HMR). It injects the new red button 
code directly into the running browser tab without refreshing the page. Your countdown clocks keep ticking, your forms stay filled out, and the button simply changes color instantly. */