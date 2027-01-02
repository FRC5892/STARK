import { Theme, type ThemeProps } from '@radix-ui/themes';
import { type ReactNode } from 'react';
import { useMediaQuery } from './use-media-query.js';

export function StarkRadixTheme({children,scaling='100%'}:{children:ReactNode;scaling?:ThemeProps['scaling']}) {
  const dark=useMediaQuery('(prefers-color-scheme: dark)');
  return <Theme asChild scaling={scaling} appearance={dark?'dark':'light'} accentColor="orange" grayColor="slate" radius="large" panelBackground="solid" hasBackground={false}>{children}</Theme>;
}
