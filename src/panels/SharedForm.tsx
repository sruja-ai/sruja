import { requestRemoval } from '../canvas/remove.ts'
import type { JsonValue } from '../model/types.ts'
import { defaultsOfEdge, defaultsOfNode, fieldsOfEdge, fieldsOfNode } from '../packs/properties.ts'
import { useDiagram } from '../state/store.ts'
import { FormSection, PropertyField } from './fields.tsx'
import type { FieldState } from './fields.tsx'
import { DeleteButton } from './DeleteButton.tsx'
import { selectionTitle } from './selection.ts'
import { commonValue, editableConnectionField, isSet, sharedFields } from './shared.ts'

/** Several things selected: the properties they all have can be changed for every one of them at once. */
export function SharedForm({ nodes, edges }: { nodes: readonly string[]; edges: readonly string[] }) {
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)

  const chosen = [
    ...model.nodes
      .filter((node) => nodes.includes(node.id))
      .map((node) => ({ props: node.props, fields: fieldsOfNode(packs, node.type), defaults: defaultsOfNode(packs, node.type) })),
    ...model.edges.filter((edge) => edges.includes(edge.id)).map((edge) => ({ props: edge.props, fields: fieldsOfEdge(packs).map(editableConnectionField), defaults: defaultsOfEdge(packs) })),
  ]
  const fields = sharedFields(chosen.map((item) => item.fields))
  const { setProperties } = useDiagram.getState()

  // An empty text or a cleared number means the property is not set, so it is taken away rather than stored as "" or null.
  const set = (key: string, value: JsonValue) => {
    const cleared = value === '' || value === null
    setProperties(nodes, edges, cleared ? {} : { [key]: value }, cleared ? [key] : [])
  }

  return (
    <form className="form" onSubmit={(event) => event.preventDefault()}>
      <header className="form__header">
        <div className="form__heading">
          <h2 className="form__kind form__kind--title">{selectionTitle(nodes.length, edges.length)}</h2>
          <span className="form__id">A change is made to all of them.</span>
        </div>
      </header>

      {fields.length === 0 ? (
        <p className="form__notice">These have no properties in common.</p>
      ) : (
        <FormSection title="Shared properties">
          {fields.map((field) => {
            const common = commonValue(chosen.map((item) => item.props[field.key] ?? item.defaults[field.key]))
            const changed = chosen.map((item) => isSet(item.props[field.key], item.defaults[field.key]))
            const state: FieldState = {
              mixed: common.mixed,
              automatic: !common.mixed && chosen.every((item) => item.defaults[field.key] !== undefined) && !changed.some(Boolean),
              onReset: field.key !== 'retries' && changed.some(Boolean) ? () => setProperties(nodes, edges, {}, [field.key]) : undefined,
            }
            return <PropertyField key={field.key} field={field} value={common.mixed ? undefined : common.value} onChange={(value) => set(field.key, value)} state={state} />
          })}
        </FormSection>
      )}

      <DeleteButton label="Delete selection" onDelete={() => requestRemoval(nodes, edges)} />
    </form>
  )
}
