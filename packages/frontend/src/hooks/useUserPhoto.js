import { useState, useEffect } from 'react'
import { getMyFacultyProfile } from '../services/api'

let _fetchedForUid = null

export function useUserPhoto(user) {
  const [photoDataUrl, setPhotoDataUrl] = useState(() => {
    try { return localStorage.getItem('facultyPhotoDataUrl') || null } catch { return null }
  })

  useEffect(() => {
    const sync = () => {
      try { setPhotoDataUrl(localStorage.getItem('facultyPhotoDataUrl') || null) } catch {}
    }
    window.addEventListener('facultyPhotoChanged', sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener('facultyPhotoChanged', sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  useEffect(() => {
    if (!user?.uid) {
      _fetchedForUid = null
      return
    }
    if (_fetchedForUid === user.uid) return
    _fetchedForUid = user.uid
    getMyFacultyProfile()
      .then(me => {
        const url = me?.photoDataUrl || null
        setPhotoDataUrl(url)
        try {
          if (url) localStorage.setItem('facultyPhotoDataUrl', url)
          else localStorage.removeItem('facultyPhotoDataUrl')
        } catch {}
      })
      .catch(() => {})
  }, [user?.uid])

  return photoDataUrl
}
