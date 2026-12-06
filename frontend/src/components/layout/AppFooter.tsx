import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'

export function AppFooter() {
  const { t } = useTranslation('oss')
  return (
    <footer className="border-t md:ml-56">
      <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-6 text-xs text-muted-foreground lg:px-10">
        <nav className="flex flex-wrap gap-4" aria-label="Documentation">
          <Link to="/terms">{t('landing.terms')}</Link>
          <a href="/source.tar.gz">{t('legal.source')}</a>
          <Link to="/privacy">{t('landing.security')}</Link>
          <Link to="/guide">{t('landing.guide')}</Link>
        </nav>
        <span>© 2026 PT Karya Nyata Teknologi, Indonesia</span>
      </div>
    </footer>
  )
}
