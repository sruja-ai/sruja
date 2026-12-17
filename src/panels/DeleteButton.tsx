import { Trash } from 'lucide-react'

export function DeleteButton({ label, onDelete }: { label: string; onDelete: () => void }) {
  return (
    <button type="button" className="delete-button" onClick={onDelete}>
      <Trash size={14} />
      {label}
    </button>
  )
}
