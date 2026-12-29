import { dependencyKey } from './dependencies.ts'
import type { Dependant } from './records.ts'
import type { ShareDb } from './shareDb.ts'
import { fromData } from './shareDocs.ts'

/** What the query reads of each link. Neither the diagram nor the directory entry is asked for. */
const DEPENDANT_FIELDS = ['access', 'ownerUid', 'createdAt', 'mode', 'title', 'teamDomain', 'version', 'publishedAt', 'expiresAt', 'listedDomain', 'dependsOnTeam']

/** Returns every live listed link of a Workspace whose published version points at this one. */
export async function readDependants(db: ShareDb, id: string, domain: string, now: Date = new Date()): Promise<Dependant[]> {
  const asked = await db.collection('shares').select(...DEPENDANT_FIELDS)
    .where('dependsOn', 'array-contains', dependencyKey(domain, id))
    .where('expiresAt', '>', now)
    .get()
  return asked.docs
    .map((one) => ({ ...fromData(one.id, one.data()), team: String(one.data().dependsOnTeam ?? '') }))
    // A service version from before this one leaves `dependsOn` behind when it unlists a link.
    .filter((link) => link.listedDomain === domain)
}
