/* Immediate FOUC prevention: Synchronously set theme class before DOM renders */
try {
  var savedTheme = localStorage.getItem('catatan_app_theme_v1');
  var metaEl = document.querySelector('meta[name="color-scheme"]');
  if (savedTheme === 'light') {
    document.documentElement.classList.add('theme-light');
    document.documentElement.classList.remove('theme-dark');
    if (metaEl) metaEl.content = 'light';
  } else {
    document.documentElement.classList.add('theme-dark');
    document.documentElement.classList.remove('theme-light');
    if (metaEl) metaEl.content = 'dark';
  }
} catch (e) {}
