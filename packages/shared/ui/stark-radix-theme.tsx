import { Theme } from '@radix-ui/themes';
import { type ReactNode } from 'react';
import { useMediaQuery } from './use-media-query.js';

export function StarkRadixTheme({children}:{children:ReactNode}) {
  const dark=useMediaQuery('(prefers-color-scheme: dark)');
  return <Theme asChild appearance={dark?'dark':'light'} accentColor="orange" grayColor="slate" radius="large" panelBackground="solid" hasBackground={false}>{children}</Theme>;
}
