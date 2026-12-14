// A badge as a medal: its emoji on a dark face inside a ring of metal in the
// accent color (see the .medal styles in src/index.css).
const SIZES = { sm: 'medal-sm', md: '', lg: 'medal-lg' } as const

export default function BadgeMedal({ icon, size = 'md', className = '' }: { icon: string; size?: keyof typeof SIZES; className?: string }) {
  return (
    <span aria-hidden="true" className={`medal ${SIZES[size]} ${className}`}>
      <span className="medal-face">{icon}</span>
    </span>
  )
}
