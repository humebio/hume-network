import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createNetworkProposeTool } from '../network-propose.js'
import { createNetworkVoteTool } from '../network-vote.js'
import { createNetworkPatternsTool } from '../network-patterns.js'
import { createNetworkStatusTool } from '../network-status.js'
import { createNetworkObserveTool } from '../network-observe.js'
import { createNetworkMinedTool } from '../network-mined.js'
import { createNetworkTools, createNetworkToolFactories } from '../index.js'
import type { NetworkNode } from '../../node/network-node.js'
import type { CachedPattern } from '../../node/cache.js'
import type { PatternMiner } from '../../miner/pattern-miner.js'
import type { MinedPattern } from '../../miner/miner-types.js'

function createMockNode(overrides: Partial<NetworkNode> = {}): NetworkNode {
  return {
    getIdentity: vi.fn().mockReturnValue({ nodeId: 'node_abc123', publicKey: 'pk_test' }),
    getPatterns: vi.fn().mockReturnValue([]),
    propose: vi.fn().mockResolvedValue('hash_abc'),
    vote: vi.fn().mockResolvedValue(undefined),
    observe: vi.fn().mockReturnValue(null),
    getMiner: vi.fn().mockReturnValue(null),
    ...overrides,
  } as unknown as NetworkNode
}

const samplePatterns: CachedPattern[] = [
  {
    id: 'pat_1',
    contentHash: 'hash_1',
    content: {
      context: { time: 'morning', activity: 'coding' },
      action: { type: 'workflow', description: 'use linter' },
      outcome: { metric: 'errors', change: '-5', confidence: 0.8 },
    },
    category: 'developer',
    weight: 7,
    syncedAt: '2025-01-01T00:00:00Z',
  },
  {
    id: 'pat_2',
    contentHash: 'hash_2',
    content: {
      context: { time: 'afternoon', activity: 'trading' },
      action: { type: 'tool', description: 'set stop loss' },
      outcome: { metric: 'loss', change: '-20%', confidence: 0.7 },
    },
    category: 'trading',
    weight: 4,
    syncedAt: '2025-01-02T00:00:00Z',
  },
]

describe('network_propose tool', () => {
  let node: NetworkNode

  beforeEach(() => {
    node = createMockNode()
  })

  it('has correct metadata', () => {
    const tool = createNetworkProposeTool(node)
    expect(tool.name).toBe('network_propose')
    expect(tool.group).toBe('network')
    expect(tool.parameters.required).toContain('category')
    expect(tool.parameters.required).toContain('observations')
  })

  it('proposes a pattern successfully', async () => {
    const tool = createNetworkProposeTool(node)
    const result = await tool.execute({
      time: 'morning',
      activity: 'coding',
      action_type: 'workflow',
      action_description: 'use linter before commit',
      metric: 'errors',
      change: '-5 per commit',
      confidence: 0.8,
      category: 'developer',
      observations: 5,
    })
    expect(result.isError).toBeUndefined()
    expect(result.content[0].text).toContain('hash_abc')
    expect(node.propose).toHaveBeenCalledTimes(1)
  })

  it('passes optional state param', async () => {
    const tool = createNetworkProposeTool(node)
    await tool.execute({
      time: 'evening',
      activity: 'relaxing',
      state: 'low stress',
      action_type: 'habit',
      action_description: 'meditation',
      metric: 'mood',
      change: 'improved',
      confidence: 0.6,
      category: 'productivity',
      observations: 3,
    })
    const call = (node.propose as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(call[0].context.state).toBe('low stress')
  })

  it('returns error when node not started', async () => {
    node = createMockNode({
      getIdentity: vi.fn().mockReturnValue(null),
    } as any)
    const tool = createNetworkProposeTool(node)
    const result = await tool.execute({
      time: 'morning',
      activity: 'coding',
      action_type: 'workflow',
      action_description: 'test',
      metric: 'speed',
      change: '+10%',
      confidence: 0.8,
      category: 'developer',
      observations: 5,
    })
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain('not started')
  })

  it('returns error when propose returns null (rejected)', async () => {
    node = createMockNode({
      propose: vi.fn().mockResolvedValue(null),
    } as any)
    const tool = createNetworkProposeTool(node)
    const result = await tool.execute({
      time: 'morning',
      activity: 'coding',
      action_type: 'workflow',
      action_description: 'test',
      metric: 'speed',
      change: '+10%',
      confidence: 0.8,
      category: 'developer',
      observations: 5,
    })
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain('rejected')
  })

  it('returns error when propose throws', async () => {
    node = createMockNode({
      propose: vi.fn().mockRejectedValue(new Error('MQTT disconnected')),
    } as any)
    const tool = createNetworkProposeTool(node)
    const result = await tool.execute({
      time: 'morning',
      activity: 'coding',
      action_type: 'workflow',
      action_description: 'test',
      metric: 'speed',
      change: '+10%',
      confidence: 0.8,
      category: 'developer',
      observations: 5,
    })
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain('MQTT disconnected')
  })
})

describe('network_vote tool', () => {
  let node: NetworkNode

  beforeEach(() => {
    node = createMockNode()
  })

  it('has correct metadata', () => {
    const tool = createNetworkVoteTool(node)
    expect(tool.name).toBe('network_vote')
    expect(tool.group).toBe('network')
    expect(tool.parameters.required).toContain('pattern_id')
    expect(tool.parameters.required).toContain('vote')
  })

  it('votes successfully', async () => {
    const tool = createNetworkVoteTool(node)
    const result = await tool.execute({
      pattern_id: 'pat_123',
      vote: 'for',
      observations: 3,
    })
    expect(result.isError).toBeUndefined()
    expect(result.content[0].text).toContain('for')
    expect(result.content[0].text).toContain('pat_123')
    expect(node.vote).toHaveBeenCalledWith('pat_123', 'for', 3)
  })

  it('returns error when node not started', async () => {
    node = createMockNode({
      getIdentity: vi.fn().mockReturnValue(null),
    } as any)
    const tool = createNetworkVoteTool(node)
    const result = await tool.execute({
      pattern_id: 'pat_123',
      vote: 'against',
      observations: 0,
    })
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain('not started')
  })

  it('returns error when vote throws', async () => {
    node = createMockNode({
      vote: vi.fn().mockRejectedValue(new Error('pattern not found')),
    } as any)
    const tool = createNetworkVoteTool(node)
    const result = await tool.execute({
      pattern_id: 'pat_999',
      vote: 'for',
      observations: 1,
    })
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain('pattern not found')
  })
})

describe('network_patterns tool', () => {
  let node: NetworkNode

  beforeEach(() => {
    node = createMockNode({
      getPatterns: vi.fn().mockReturnValue(samplePatterns),
    } as any)
  })

  it('has correct metadata', () => {
    const tool = createNetworkPatternsTool(node)
    expect(tool.name).toBe('network_patterns')
    expect(tool.group).toBe('network')
  })

  it('lists all patterns', async () => {
    const tool = createNetworkPatternsTool(node)
    const result = await tool.execute({})
    expect(result.isError).toBeUndefined()
    const data = JSON.parse(result.content[0].text!)
    expect(data.count).toBe(2)
    expect(data.category).toBe('all')
    expect(data.patterns).toHaveLength(2)
    expect(data.patterns[0].id).toBe('pat_1')
  })

  it('filters by category', async () => {
    const tool = createNetworkPatternsTool(node)
    await tool.execute({ category: 'developer' })
    expect(node.getPatterns).toHaveBeenCalledWith('developer')
  })

  it('respects limit parameter', async () => {
    const tool = createNetworkPatternsTool(node)
    const result = await tool.execute({ limit: 1 })
    const data = JSON.parse(result.content[0].text!)
    expect(data.count).toBe(1)
    expect(data.patterns).toHaveLength(1)
  })

  it('returns pattern fields correctly', async () => {
    const tool = createNetworkPatternsTool(node)
    const result = await tool.execute({})
    const data = JSON.parse(result.content[0].text!)
    const pat = data.patterns[0]
    expect(pat.id).toBe('pat_1')
    expect(pat.category).toBe('developer')
    expect(pat.weight).toBe(7)
    expect(pat.context.time).toBe('morning')
    expect(pat.action.description).toBe('use linter')
    expect(pat.outcome.change).toBe('-5')
  })
})

describe('network_status tool', () => {
  it('returns connected status', async () => {
    const node = createMockNode({
      getPatterns: vi.fn().mockReturnValue(samplePatterns),
    } as any)
    const tool = createNetworkStatusTool(node)
    const result = await tool.execute({})
    const data = JSON.parse(result.content[0].text!)
    expect(data.connected).toBe(true)
    expect(data.nodeId).toBe('node_abc123')
    expect(data.cachedPatterns).toBe(2)
  })

  it('returns disconnected when no identity', async () => {
    const node = createMockNode({
      getIdentity: vi.fn().mockReturnValue(null),
      getPatterns: vi.fn().mockReturnValue([]),
    } as any)
    const tool = createNetworkStatusTool(node)
    const result = await tool.execute({})
    const data = JSON.parse(result.content[0].text!)
    expect(data.connected).toBe(false)
    expect(data.nodeId).toBeNull()
    expect(data.cachedPatterns).toBe(0)
  })

  it('counts patterns by category', async () => {
    const node = createMockNode({
      getPatterns: vi.fn().mockReturnValue(samplePatterns),
    } as any)
    const tool = createNetworkStatusTool(node)
    const result = await tool.execute({})
    const data = JSON.parse(result.content[0].text!)
    expect(data.byCategory.developer).toBe(1)
    expect(data.byCategory.trading).toBe(1)
    expect(data.byCategory.productivity).toBe(0)
  })
})

describe('createNetworkTools', () => {
  it('returns all 6 tools', () => {
    const node = createMockNode()
    const tools = createNetworkTools(node)
    expect(tools).toHaveLength(6)
    const names = tools.map((t) => t.name)
    expect(names).toContain('network_propose')
    expect(names).toContain('network_vote')
    expect(names).toContain('network_patterns')
    expect(names).toContain('network_status')
    expect(names).toContain('network_observe')
    expect(names).toContain('network_mined')
  })

  it('all tools have group "network"', () => {
    const node = createMockNode()
    const tools = createNetworkTools(node)
    tools.forEach((t) => expect(t.group).toBe('network'))
  })
})

describe('createNetworkToolFactories', () => {
  it('returns 6 factory functions', () => {
    const node = createMockNode()
    const factories = createNetworkToolFactories(node)
    expect(factories).toHaveLength(6)
    factories.forEach((f) => expect(typeof f).toBe('function'))
  })

  it('each factory returns a tool when called with ctx', () => {
    const node = createMockNode()
    const factories = createNetworkToolFactories(node)
    const fakeCtx = { config: {} }
    const tools = factories.map((f) => f(fakeCtx))
    expect(tools).toHaveLength(6)
    const names = tools.map((t) => t.name)
    expect(names).toContain('network_propose')
    expect(names).toContain('network_vote')
    expect(names).toContain('network_patterns')
    expect(names).toContain('network_status')
    expect(names).toContain('network_observe')
    expect(names).toContain('network_mined')
  })

  it('factory tools have execute(params, ctx) signature', async () => {
    const node = createMockNode({
      getPatterns: vi.fn().mockReturnValue(samplePatterns),
    } as any)
    const factories = createNetworkToolFactories(node)
    const statusFactory = factories.find((f) => f({}).name === 'network_status')!
    const tool = statusFactory({})

    // execute accepts (params, ctx) — OpenClaw compatible
    const result = await tool.execute({}, { config: {} })
    const data = JSON.parse(result.content[0].text!)
    expect(data.connected).toBe(true)
    expect(data.cachedPatterns).toBe(2)
  })

  it('factory tools work without ctx (ctx is optional)', async () => {
    const node = createMockNode()
    const factories = createNetworkToolFactories(node)
    const voteFactory = factories.find((f) => f({}).name === 'network_vote')!
    const tool = voteFactory({})

    const result = await tool.execute({
      pattern_id: 'pat_1',
      vote: 'for',
      observations: 2,
    })
    expect(result.isError).toBeUndefined()
    expect(node.vote).toHaveBeenCalledWith('pat_1', 'for', 2)
  })
})

// ── network_observe tool ──────────────────────────────────────────

describe('network_observe tool', () => {
  it('has correct metadata', () => {
    const node = createMockNode()
    const tool = createNetworkObserveTool(node)
    expect(tool.name).toBe('network_observe')
    expect(tool.group).toBe('network')
    expect(tool.parameters.required).toContain('category')
    expect(tool.parameters.required).toContain('actionType')
  })

  it('returns error when miner is not enabled', async () => {
    const node = createMockNode({ observe: vi.fn().mockReturnValue(null) } as any)
    const tool = createNetworkObserveTool(node)
    const result = await tool.execute({
      category: 'developer',
      time: 'morning',
      activity: 'coding',
      actionType: 'workflow',
      actionDescription: 'run tests',
      metric: 'ci_failures',
      change: '-80%',
    })
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain('not enabled')
  })

  it('returns mined pattern on success', async () => {
    const minedResult: MinedPattern = {
      contentHash: 'hash_xyz',
      content: {
        context: { time: 'morning', activity: 'coding' },
        action: { type: 'workflow', description: 'run tests' },
        outcome: { metric: 'ci_failures', change: '-80%', confidence: 0.3 },
      },
      category: 'developer',
      observations: 2,
      confidence: 0.3,
      firstSeen: '2025-01-01T00:00:00Z',
      lastSeen: '2025-01-01T01:00:00Z',
      proposed: false,
    }
    const node = createMockNode({ observe: vi.fn().mockReturnValue(minedResult) } as any)
    const tool = createNetworkObserveTool(node)
    const result = await tool.execute({
      category: 'developer',
      time: 'morning',
      activity: 'coding',
      actionType: 'workflow',
      actionDescription: 'run tests',
      metric: 'ci_failures',
      change: '-80%',
    })
    expect(result.isError).toBeUndefined()
    const data = JSON.parse(result.content[0].text!)
    expect(data.contentHash).toBe('hash_xyz')
    expect(data.observations).toBe(2)
    expect(data.confidence).toBe(0.3)
    expect(data.ready).toBe(false) // 2 < 3
  })

  it('marks ready when observations >= 3 and not proposed', async () => {
    const minedResult: MinedPattern = {
      contentHash: 'hash_xyz',
      content: {
        context: { time: 'morning', activity: 'coding' },
        action: { type: 'workflow', description: 'run tests' },
        outcome: { metric: 'ci_failures', change: '-80%', confidence: 0.7 },
      },
      category: 'developer',
      observations: 5,
      confidence: 0.7,
      firstSeen: '2025-01-01T00:00:00Z',
      lastSeen: '2025-01-01T05:00:00Z',
      proposed: false,
    }
    const node = createMockNode({ observe: vi.fn().mockReturnValue(minedResult) } as any)
    const tool = createNetworkObserveTool(node)
    const result = await tool.execute({
      category: 'developer',
      time: 'morning',
      activity: 'coding',
      actionType: 'workflow',
      actionDescription: 'run tests',
      metric: 'ci_failures',
      change: '-80%',
    })
    const data = JSON.parse(result.content[0].text!)
    expect(data.ready).toBe(true)
  })
})

// ── network_mined tool ────────────────────────────────────────────

describe('network_mined tool', () => {
  const sampleMined: MinedPattern[] = [
    {
      contentHash: 'hash_a',
      content: {
        context: { time: 'morning', activity: 'coding' },
        action: { type: 'workflow', description: 'run tests' },
        outcome: { metric: 'ci_failures', change: '-80%', confidence: 0.8 },
      },
      category: 'developer',
      observations: 5,
      confidence: 0.8,
      firstSeen: '2025-01-01T00:00:00Z',
      lastSeen: '2025-01-05T00:00:00Z',
      proposed: false,
    },
    {
      contentHash: 'hash_b',
      content: {
        context: { time: 'afternoon', activity: 'trading' },
        action: { type: 'tool', description: 'set stop loss' },
        outcome: { metric: 'loss', change: '-20%', confidence: 0.4 },
      },
      category: 'trading',
      observations: 2,
      confidence: 0.4,
      firstSeen: '2025-01-02T00:00:00Z',
      lastSeen: '2025-01-03T00:00:00Z',
      proposed: true,
    },
  ]

  function createMockMiner(patterns: MinedPattern[], readyPatterns?: MinedPattern[]): PatternMiner {
    return {
      getPatterns: vi.fn().mockReturnValue(patterns),
      getReadyPatterns: vi.fn().mockReturnValue(readyPatterns ?? patterns.filter((p) => !p.proposed)),
    } as unknown as PatternMiner
  }

  it('has correct metadata', () => {
    const node = createMockNode()
    const tool = createNetworkMinedTool(node)
    expect(tool.name).toBe('network_mined')
    expect(tool.group).toBe('network')
  })

  it('returns error when miner is not enabled', async () => {
    const node = createMockNode({ getMiner: vi.fn().mockReturnValue(null) } as any)
    const tool = createNetworkMinedTool(node)
    const result = await tool.execute({})
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain('not enabled')
  })

  it('lists all patterns by default', async () => {
    const miner = createMockMiner(sampleMined)
    const node = createMockNode({ getMiner: vi.fn().mockReturnValue(miner) } as any)
    const tool = createNetworkMinedTool(node)
    const result = await tool.execute({})
    expect(result.isError).toBeUndefined()
    const data = JSON.parse(result.content[0].text!)
    expect(data.filter).toBe('all')
    expect(data.total).toBe(2)
    expect(data.patterns).toHaveLength(2)
    expect(data.patterns[0].contentHash).toBe('hash_a')
    expect(data.patterns[1].proposed).toBe(true)
  })

  it('filters ready patterns', async () => {
    const readyOnly = [sampleMined[0]] // hash_a is not proposed
    const miner = createMockMiner(sampleMined, readyOnly)
    const node = createMockNode({ getMiner: vi.fn().mockReturnValue(miner) } as any)
    const tool = createNetworkMinedTool(node)
    const result = await tool.execute({ filter: 'ready' })
    const data = JSON.parse(result.content[0].text!)
    expect(data.filter).toBe('ready')
    expect(data.total).toBe(1)
    expect(data.patterns[0].contentHash).toBe('hash_a')
    expect(miner.getReadyPatterns).toHaveBeenCalled()
  })

  it('includes pattern details in output', async () => {
    const miner = createMockMiner(sampleMined)
    const node = createMockNode({ getMiner: vi.fn().mockReturnValue(miner) } as any)
    const tool = createNetworkMinedTool(node)
    const result = await tool.execute({})
    const data = JSON.parse(result.content[0].text!)
    const pat = data.patterns[0]
    expect(pat.category).toBe('developer')
    expect(pat.observations).toBe(5)
    expect(pat.confidence).toBe(0.8)
    expect(pat.context.time).toBe('morning')
    expect(pat.action.description).toBe('run tests')
    expect(pat.outcome.change).toBe('-80%')
  })
})
