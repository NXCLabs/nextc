import React from 'react'
import { ArrowRight, KeyRound, Monitor, Moon, Sun } from 'lucide-react'
import type { ModelSelection } from '@shared/types'
import { useStore } from '../store'
import { Btn, LogoMark } from '../components/ui'

const THEMES = [
  { id: 'forest', label: 'Forest', icon: Sun },
  { id: 'ember', label: 'Ember', icon: Sun },
  { id: 'sepia', label: 'Sepia', icon: Sun },
  { id: 'graphite', label: 'Graphite', icon: Moon },
  { id: 'obsidian', label: 'Obsidian', icon: Moon },
] as const

export function SetupView() {
  const { settings, caps, models, loadModels, updateSettings, setView, toast } = useStore()

  React.useEffect(() => {
    void loadModels('nextc-free')
  }, [loadModels])

  const saveSetup = async (selection?: ModelSelection, view: 'welcome' | 'settings' = 'welcome') => {
    try {
      await updateSettings({
        onboardingDone: true,
        ...(selection ? { selection } : {}),
      })
      setView(view)
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const selectTheme = async (theme: typeof THEMES[number]['id']) => {
    if (!settings || settings.appearance.theme === theme) return
    try {
      await updateSettings({
        appearance: { ...settings.appearance, theme },
      })
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  if (!settings) return null

  const freeModel = models['nextc-free']?.models.find(model => model.available)?.id
    || caps?.['nextc-free']?.suggestedModel
  const modelSelection: ModelSelection | undefined = freeModel
    ? { provider: 'nextc-free', model: freeModel }
    : undefined

  return (
    <div className="setup-screen">
      <div className="setup-content">
        <div className="setup-brand">
          <LogoMark size={26} />
          <span>NextC</span>
        </div>

        <div className="setup-intro">
          <div className="setup-kicker">First run</div>
          <h1>Make NextC yours</h1>
          <p>Choose how you want to work. You can change these options any time in Settings.</p>
        </div>

        <div className="setup-options">
          <section className="setup-option">
            <div className="setup-option-icon"><Monitor size={17} /></div>
            <div className="setup-option-copy">
              <h2>Start with NextC Free</h2>
              <p>Use a hosted model without adding an API key or creating an account.</p>
            </div>
            <Btn
              variant="primary"
              size="md"
              icon={<ArrowRight size={15} />}
              disabled={!modelSelection}
              onClick={() => void saveSetup(modelSelection)}
            >
              Continue
            </Btn>
          </section>

          <section className="setup-option">
            <div className="setup-option-icon"><KeyRound size={17} /></div>
            <div className="setup-option-copy">
              <h2>Connect another provider</h2>
              <p>Add your own provider key, or connect a local Ollama server.</p>
            </div>
            <Btn size="md" onClick={() => void saveSetup(undefined, 'settings')}>
              Configure
            </Btn>
          </section>
        </div>

        <section className="setup-appearance" aria-labelledby="setup-theme-title">
          <div>
            <h2 id="setup-theme-title">Appearance</h2>
            <p>Pick a theme for your workspace.</p>
          </div>
          <div className="setup-themes" role="group" aria-label="Theme">
            {THEMES.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                className={`setup-theme ${settings.appearance.theme === id ? 'selected' : ''}`}
                aria-pressed={settings.appearance.theme === id}
                onClick={() => void selectTheme(id)}
              >
                <Icon size={14} />
                {label}
              </button>
            ))}
          </div>
        </section>

        <button
          type="button"
          className="setup-skip"
          onClick={() => void saveSetup()}
        >
          Do this later
        </button>
      </div>
    </div>
  )
}
