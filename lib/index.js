/**
 * dsh-models-toggle —— host 半边。
 *
 * 目标：模型可以「停用」但不必删除。停用状态存在 pi-ai 的模型条目上（`disabled: true`），
 * 设置页那一行有开关（见 lib/client.js，官方模型设置界面的同款代码 + 开关）；
 * 本文件负责**让停用真的生效**：把停用的模型从 `llm.listModels()` 的结果里去掉，
 * 于是模型选择器、子代理白名单之类按目录取模型的地方都不再出现它。
 *
 * 为什么不在 pi-ai 里过滤：桌面版的 pi-ai 打包在 app.asar 里，改它等于改官方安装包。
 * 这里改成在 LLM seam 上包一层，对任何 adapter 都成立，也不需要复制 pi-ai 那一大坨代码。
 *
 * 停用状态从哪读：`ctx.settings.describe()` 给出的 `llm-pi-ai` 命名空间**当前生效值**，
 * 每次调用都现读，所以设置页勾掉开关后立刻生效，不用重启。
 *
 * 另外顺带兜底一个默认值：pi-ai 的模型在 provider 没显式配 `reasoning` 时，
 * 只要声明了 `off` 档位，`defaultEffort` 就会落到 `off`（DSH 0.3.0 的规则）。
 * 这里在 LLM seam 上把未显式配置的模型的默认档位改成 `medium`（模型支持时），
 * 对模型选择器展示和请求实际发送的档位都生效，同样不碰官方安装包。
 */

/** pi-ai 的设置命名空间（见 dsh-llm-pi-ai 里的 NS 常量）。 */
const PI_AI_NS = 'llm-pi-ai'
/** 未显式配置推理等级时的默认档位。 */
const DEFAULT_REASONING_EFFORT = 'medium'

export const name = 'dsh-models-toggle'

/** `llm` 用来取模型目录，`settings` 用来读停用标记。 */
export const inject = ['llm', 'settings']

/** 从 `llm-pi-ai` 命名空间当前生效值里取某个 provider 的配置。 */
function providerConfig(ctx, provider) {
  try {
    const descriptors = ctx.settings.describe({ redactSecrets: true })
    const descriptor = Array.isArray(descriptors) ? descriptors.find((item) => item.ns === PI_AI_NS) : undefined
    const providers = descriptor?.value?.providers
    if (providers === null || typeof providers !== 'object') return undefined
    const value = providers[provider]
    return value !== null && typeof value === 'object' ? value : undefined
  } catch (error) {
    // 配置刚被改动、schema 还没就绪时会短暂失败：记一笔就好，别把调用弄挂
    ctx.logger?.('dsh-models-toggle')?.warn?.('读取模型配置失败：%s', error instanceof Error ? error.message : String(error))
    return undefined
  }
}

/**
 * 取某个 provider 下被停用的模型 id 集合。
 * 读不到就把集合留空——宁可多显示一个模型，也不要因为读配置失败让选择器空掉。
 */
function disabledModelIds(ctx, provider) {
  const hidden = new Set()
  const models = providerConfig(ctx, provider)?.models
  if (!Array.isArray(models)) return hidden
  for (const model of models) {
    if (model && model.disabled === true && typeof model.id === 'string') hidden.add(model.id)
  }
  return hidden
}

/** 读某个 provider 是否显式配置了默认推理等级；没配（或读不到）返回 undefined。 */
function configuredReasoning(ctx, provider) {
  const value = providerConfig(ctx, provider)?.reasoning
  return typeof value === 'string' ? value : undefined
}

/** 模型信息里未显式配置默认档位、且支持 medium 时，把 defaultEffort 兜底成 medium。 */
function withDefaultReasoning(ctx, info) {
  const reasoning = info?.reasoning
  if (reasoning === undefined || !Array.isArray(reasoning.efforts)) return info
  if (configuredReasoning(ctx, info.provider) !== undefined) return info
  if (!reasoning.efforts.some((effort) => effort?.id === DEFAULT_REASONING_EFFORT)) return info
  if (reasoning.defaultEffort !== undefined && reasoning.defaultEffort !== 'off') return info
  return {
    ...info,
    reasoning: { ...reasoning, defaultEffort: DEFAULT_REASONING_EFFORT },
  }
}

export function apply(ctx) {
  ctx.effect(() => {
    const llm = ctx.llm
    const original = llm.listModels

    const wrapped = async function listModels(provider) {
      const models = await original.call(this === undefined ? llm : this, provider)
      const hidden = disabledModelIds(ctx, provider)
      if (hidden.size === 0 || !Array.isArray(models)) return models
      return models.filter((model) => !hidden.has(model?.id))
    }

    llm.listModels = wrapped

    return () => {
      // 只还原自己装的那一层，避免把别人后装的包装一起拆掉
      if (llm.listModels === wrapped) llm.listModels = original
    }
  })

  // 默认推理等级兜底：模型信息、校验配置和真正发请求前都补上 medium
  ctx.effect(() => {
    const llm = ctx.llm
    const originalResolveModelInfo = llm.resolveModelInfo
    const originalResolveCallConfig = llm.resolveCallConfig
    const originalPrepareCall = llm.prepareCall

    /** 未显式指定档位且模型支持 medium 时，把配置补成 medium。 */
    const adjustConfig = async (self, config, signal) => {
      if (config === null || typeof config !== 'object') return config
      if (config.reasoningEffort !== undefined) return config
      if (configuredReasoning(ctx, config.provider) !== undefined) return config
      let info
      try {
        info = await originalResolveModelInfo.call(self, config.provider, config.model, signal)
      } catch {
        return config
      }
      if (!Array.isArray(info?.reasoning?.efforts)) return config
      if (!info.reasoning.efforts.some((effort) => effort?.id === DEFAULT_REASONING_EFFORT)) return config
      return { ...config, reasoningEffort: DEFAULT_REASONING_EFFORT }
    }

    const wrappedResolveModelInfo = async function resolveModelInfo(provider, model, signal) {
      const self = this === undefined ? llm : this
      const info = await originalResolveModelInfo.call(self, provider, model, signal)
      return withDefaultReasoning(ctx, info)
    }

    const wrappedResolveCallConfig = async function resolveCallConfig(config, signal) {
      const self = this === undefined ? llm : this
      const adjusted = await adjustConfig(self, config, signal)
      return originalResolveCallConfig.call(self, adjusted, signal)
    }

    const wrappedPrepareCall = async function prepareCall(config, signal, configure) {
      const self = this === undefined ? llm : this
      const adjusted = await adjustConfig(self, config, signal)
      return originalPrepareCall.call(self, adjusted, signal, configure)
    }

    llm.resolveModelInfo = wrappedResolveModelInfo
    llm.resolveCallConfig = wrappedResolveCallConfig
    llm.prepareCall = wrappedPrepareCall

    return () => {
      if (llm.resolveModelInfo === wrappedResolveModelInfo) llm.resolveModelInfo = originalResolveModelInfo
      if (llm.resolveCallConfig === wrappedResolveCallConfig) llm.resolveCallConfig = originalResolveCallConfig
      if (llm.prepareCall === wrappedPrepareCall) llm.prepareCall = originalPrepareCall
    }
  })
}
