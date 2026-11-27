export const IS_DESKTOP_BUILD = ['desktop', 'desktop-once'].includes(import.meta.env.MODE);
export const IS_DESKTOP_ONCE_BUILD = import.meta.env.MODE === 'desktop-once';
export const IS_SUBSCRIPTION_DESKTOP_BUILD = import.meta.env.MODE === 'desktop';
