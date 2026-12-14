import { useEffect, useState } from 'react'

// A small note at the top of every screen while the device has no internet:
// songs cannot load and nothing can be saved until it is back.
export default function OfflineNote() {
  const [offline, setOffline] = useState(() => !navigator.onLine)
  useEffect(() => {
    const look = () => setOffline(!navigator.onLine)
    window.addEventListener('online', look)
    window.addEventListener('offline', look)
    return () => {
      window.removeEventListener('online', look)
      window.removeEventListener('offline', look)
    }
  }, [])
  if (!offline) return null
  return (
    <p role="status" data-offline="" className="fixed inset-x-0 top-0 z-[90] bg-amber-400 px-4 py-1.5 text-center text-sm font-semibold text-black">
      No internet. Songs and changes wait until you are back online.
    </p>
  )
}
