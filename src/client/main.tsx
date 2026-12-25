import { type ReactNode, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './theme.css'
import './app.css'
import { App } from './App'
import { restore } from './restore'

async function page(): Promise<ReactNode> {
  if (location.pathname !== '/guide') return <App initial={await restore()} />
  const { Guide } = await import('./Guide')
  return <Guide />
}

const root = document.getElementById('root')
if (root) createRoot(root).render(<StrictMode>{await page()}</StrictMode>)
