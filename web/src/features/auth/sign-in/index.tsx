import { Link, useSearch } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { useStatus } from '@/hooks/use-status'
import { promoReturnPath } from '@/lib/promo-link'

import { AuthLayout } from '../auth-layout'
import { UserAuthForm } from './components/user-auth-form'

export function SignIn() {
  const { t } = useTranslation()
  const { redirect } = useSearch({ from: '/(auth)/sign-in' })
  const { status } = useStatus()

  return (
    <AuthLayout>
      <div className='vl-auth-content'>
        <header className='vl-auth-head'>
          <h1>{t('Sign in')}</h1>
          {!status?.self_use_mode_enabled &&
            status?.register_enabled !== false && (
              <p>
                {t("Don't have an account?")}{' '}
                <Link
                  to='/sign-up'
                  search={{ redirect: promoReturnPath(redirect) }}
                >
                  {t('Sign up')}
                </Link>
              </p>
            )}
        </header>

        <UserAuthForm redirectTo={redirect} />
      </div>
    </AuthLayout>
  )
}
