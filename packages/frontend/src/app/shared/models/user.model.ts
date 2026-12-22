export type Role = 'admin' | 'member';

export interface AuthUser {
  id: number;
  name: string;
  role: Role;
  /** The language of their Shopping page and Shop mode (shared/app-ui-lang.ts); English when left out. */
  uiLang?: 'en' | 'yue' | 'zh' | 'vi';
}
