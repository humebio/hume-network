/**
 * Minimal tool type definitions matching hume-core's HumeCoreTool interface.
 * Defined locally to avoid circular dependency on hume-core.
 */

export type ToolGroup = 'network'

export interface ToolParam {
  type: 'string' | 'number' | 'boolean' | 'object' | 'array'
  description?: string
  required?: boolean
  default?: unknown
  enum?: string[]
  minimum?: number
  maximum?: number
}

export interface ToolParamSchema {
  type: 'object'
  properties: Record<string, ToolParam>
  required?: string[]
}

export interface ToolResultContent {
  type: 'text' | 'error'
  text?: string
}

export interface ToolResult {
  content: ToolResultContent[]
  isError?: boolean
  metadata?: Record<string, unknown>
}

export interface NetworkTool {
  name: string
  label: string
  description: string
  group: ToolGroup
  parameters: ToolParamSchema
  execute: (params: Record<string, unknown>) => Promise<ToolResult>
}

export function textResult(text: string): ToolResult {
  return { content: [{ type: 'text', text }] }
}

export function errorResult(message: string): ToolResult {
  return { content: [{ type: 'error', text: message }], isError: true }
}

export function jsonResult(data: unknown): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
}
