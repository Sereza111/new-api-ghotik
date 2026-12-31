import { Link, useSearch } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { AuthLayout } from '../auth-layout'
import { SignUpForm } from './components/sign-up-form'

export function SignUp() {
  const { t } = useTranslation()
  const { redirect } = useSearch({ from: '/(auth)/sign-up' })

  return (
    <AuthLayout>
      <div className='vl-auth-content'>
        <header className='vl-auth-head'>
          <h1>{t('Create an account')}</h1>
          <p>
            {t('Already have an account?')}{' '}
            <Link to='/sign-in' search={{ redirect }}>
              {t('Sign in')}
            </Link>
          </p>
        </header>

        <SignUpForm redirectTo={redirect} />
      </div>
    </AuthLayout>
  )
}
