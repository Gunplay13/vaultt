try {
  const theme = localStorage.getItem('sfv-theme') || 'auto';
  const dark = theme === 'dark' || (theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  if (dark) document.documentElement.classList.add('dark');
} catch {
  // Theme preference is optional when browser storage is unavailable.
}
