/** Setting names whose value is an address even without a scheme or a port, as in `DB_HOST: postgres`. */
const ADDRESS_SETTING = /(^|_)(HOST|HOSTS|HOSTNAME|ADDR|ADDRESS|URL|URLS|URI|SERVER|SERVERS|ENDPOINT|ENDPOINTS|BROKER|BROKERS)$/i

/** Settings that name who may call in, so an address in them is no call out. */
const INCOMING_SETTING = /ALLOW|CORS|ORIGIN|VIRTUAL_HOST/i

const SCHEME = /^(?:[a-z][\w+.:-]*:\/\/|host=)/i
const PORT = /:(?:\d{2,5}|\$\{[^}]*\})$/

/**
 * Returns the services whose address stands in the environment settings, each once. `namespaceByService` holds every
 * service of the file, with its namespace where there is one. Only names are returned: a value can hold a password.
 */
export function servicesAddressedIn(environment: Readonly<Record<string, string>>, namespaceByService: ReadonlyMap<string, string | undefined>): string[] {
  const found = new Set<string>()
  for (const host of addressedHosts(environment)) {
    const service = serviceOfHost(host, namespaceByService)
    if (service !== undefined) found.add(service)
  }
  return [...found]
}

/** Hosts may be sensitive. Resolve them locally and keep only matched services. */
export function* addressedHosts(environment: Readonly<Record<string, string>>) {
  for (const [setting, value] of Object.entries(environment)) {
    if (INCOMING_SETTING.test(setting)) continue
    for (const part of value.split(/[\s,;]+/)) {
      const withoutScheme = part.replace(SCHEME, '')
      const authority = withoutScheme.split(/[/?#]/)[0]!
      const address = authority.slice(authority.lastIndexOf('@') + 1)
      if (withoutScheme === part && !PORT.test(address) && !ADDRESS_SETTING.test(setting)) continue
      yield address.replace(PORT, '')
    }
  }
}

/** Returns the service a host names: by its own name, or by its cluster name such as `cart.shop.svc.cluster.local`. */
function serviceOfHost(host: string, namespaceByService: ReadonlyMap<string, string | undefined>): string | undefined {
  if (namespaceByService.has(host)) return host
  const [name, namespace, ...rest] = host.split('.')
  if (name === undefined || namespace === undefined || !namespaceByService.has(name)) return undefined
  const known = namespaceByService.get(name)
  if (known !== undefined && known !== namespace) return undefined
  const suffix = rest.join('.')
  // `cart.shop` alone could be a public domain, so it counts only where the file gives that namespace.
  return suffix === 'svc' || suffix === 'svc.cluster.local' || (suffix === '' && known !== undefined) ? name : undefined
}
