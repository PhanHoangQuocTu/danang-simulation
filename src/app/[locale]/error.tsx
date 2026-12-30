'use client';

import { ErrorState } from '@/components/common';
import { Button } from '@/components/ui/button';
import { isDevelopmentEnv } from '@/constants/env';
import { useTranslations } from '@/hooks';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { t } = useTranslations('common');
  const description = isDevelopmentEnv && error.message ? error.message : t('error.description');

  return (
    <div className='mx-auto max-w-xl p-8'>
      <ErrorState
        title={t('error.title')}
        description={description}
        action={
          <Button size='sm' variant='outline' onClick={reset}>
            {t('actions.retry')}
          </Button>
        }
      />
    </div>
  );
}
