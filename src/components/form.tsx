import { useId, useState, type ComponentProps, type ReactNode } from 'react'

// Small form pieces shared by the login, join and admin screens.

const inputClass =
  'w-full rounded-xl border border-neutral-700 bg-neutral-900 px-4 py-3 text-base text-neutral-50 placeholder:text-neutral-500 focus:border-emerald-400 focus:outline-none'

interface FieldProps extends Omit<ComponentProps<'input'>, 'className' | 'id'> {
  label: string
  hint?: ReactNode
  // The label is then only read out, not shown: for rows where the
  // placeholder already says what the box is for.
  hideLabel?: boolean
}

export function TextField({ label, hint, hideLabel = false, ...input }: FieldProps) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'text-sm font-medium text-neutral-200'}>
        {label}
      </label>
      <input id={id} className={inputClass} {...input} />
      {hint && <p className="text-sm text-neutral-400">{hint}</p>}
    </div>
  )
}

// A password box with a Show / Hide button, so typing on a phone is less error-prone.
export function PasswordField({ label, hint, ...input }: Omit<FieldProps, 'type'>) {
  const id = useId()
  const [visible, setVisible] = useState(false)
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-neutral-200">
        {label}
      </label>
      <div className="relative">
        <input id={id} type={visible ? 'text' : 'password'} className={`${inputClass} pr-20`} {...input} />
        <button
          type="button"
          onClick={() => setVisible((value) => !value)}
          aria-pressed={visible}
          className="absolute inset-y-0 right-0 px-4 text-sm font-medium text-neutral-300"
        >
          {visible ? 'Hide' : 'Show'}
        </button>
      </div>
      {hint && <p className="text-sm text-neutral-400">{hint}</p>}
    </div>
  )
}

export function PrimaryButton({ children, ...button }: Omit<ComponentProps<'button'>, 'className'>) {
  return (
    <button
      className="w-full rounded-full bg-emerald-500 px-5 py-3 text-base font-bold text-black disabled:opacity-50"
      {...button}
    >
      {children}
    </button>
  )
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-xl bg-red-500/15 px-4 py-3 text-sm text-red-200">
      {children}
    </p>
  )
}
