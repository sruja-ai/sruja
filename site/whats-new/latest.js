// The permanent link still works offline from the API or when GitHub rate limits requests.
const latest = document.getElementById('latest-release')
fetch('https://api.github.com/repos/sruja-ai/sruja/releases/latest', { referrerPolicy: 'no-referrer' })
  .then(response => response.ok ? response.json() : null)
  .then(release => {
    const version = /^sruja-v(\d+\.\d+\.\d+)$/.exec(release?.tag_name)?.[1]
    if (version) {
      latest.href = 'https://github.com/sruja-ai/sruja/releases/tag/sruja-v' + version
      latest.textContent = 'Latest release · Sruja ' + version + ' →'
    }
  })
  .catch(() => {})
