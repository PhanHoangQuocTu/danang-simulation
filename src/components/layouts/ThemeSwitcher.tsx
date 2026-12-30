'use client';

import { CheckIcon, MonitorIcon, MoonIcon, SunIcon } from 'lucide-react';

import { useTheme } from '@/components/providers/ThemeProvider';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Theme } from '@/enums/enum';
import { useTranslations } from '@/hooks';

export const ThemeSwitcher = () => {
  const { t } = useTranslations('common.theme');
  const { theme, setTheme } = useTheme();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant='outline' size='icon-sm' aria-label={t('label')}>
          <SunIcon className='dark:hidden' />
          <MoonIcon className='hidden dark:block' />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end'>
        <DropdownMenuItem onSelect={() => setTheme(Theme.LIGHT)}>
          <SunIcon /> {t('light')}
          {theme === Theme.LIGHT ? <CheckIcon className='ml-auto' /> : null}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setTheme(Theme.DARK)}>
          <MoonIcon /> {t('dark')}
          {theme === Theme.DARK ? <CheckIcon className='ml-auto' /> : null}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setTheme(Theme.SYSTEM)}>
          <MonitorIcon /> {t('system')}
          {theme === Theme.SYSTEM ? <CheckIcon className='ml-auto' /> : null}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
