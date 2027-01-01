import { EDGE_COORD_LIMIT, EDGE_WAYPOINT_LIMIT } from './edgeLayout.ts'

export const positionSchema = (nonNegative: { type: string; minimum: number }) => ({
  type: 'object',
  additionalProperties: false,
  required: ['x', 'y', 'w', 'h'],
  properties: { x: { type: 'number' }, y: { type: 'number' }, w: { ...nonNegative, exclusiveMinimum: 0 }, h: { ...nonNegative, exclusiveMinimum: 0 } },
})

export const edgeLayoutPropSchema = {
  type: 'object',
  description: 'Manual routing overrides for connections, by edge id: chosen anchor sides, side offsets, intermediate waypoints, and label position. Left out when every connection is auto-routed.',
  additionalProperties: { $ref: '#/$defs/edgeLayout' },
}

export const edgeAnchorSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['side'],
  properties: {
    side: { type: 'string', enum: ['top', 'right', 'bottom', 'left'] },
    offset: { type: 'number', minimum: 0, maximum: 1 },
  },
}

export const edgeLayoutSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    from: { $ref: '#/$defs/edgeAnchor' },
    to: { $ref: '#/$defs/edgeAnchor' },
    waypoints: {
      type: 'array',
      maxItems: EDGE_WAYPOINT_LIMIT,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['x', 'y'],
        properties: {
          x: { type: 'number', minimum: -EDGE_COORD_LIMIT, maximum: EDGE_COORD_LIMIT },
          y: { type: 'number', minimum: -EDGE_COORD_LIMIT, maximum: EDGE_COORD_LIMIT },
        },
      },
    },
    labelAt: { type: 'number', minimum: 0, maximum: 1 },
  },
}
