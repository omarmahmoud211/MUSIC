// A person's picture: their emoji on a circle of their color.
const SIZES = {
  sm: 'h-10 w-10 text-xl',
  md: 'h-12 w-12 text-2xl',
  lg: 'h-20 w-20 text-4xl',
} as const

interface AvatarProps {
  emoji: string
  color: string
  size?: keyof typeof SIZES
}

export default function Avatar({ emoji, color, size = 'md' }: AvatarProps) {
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-full ${SIZES[size]}`}
      style={{ backgroundColor: color }}
      aria-hidden="true"
    >
      {emoji}
    </span>
  )
}
