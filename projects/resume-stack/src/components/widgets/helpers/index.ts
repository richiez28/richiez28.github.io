import i18n from 'i18next'
import { toast } from 'sonner'

import type { IWidgetNode } from '#widgets/types'
import { storageService } from '@/services/storage'
import { widgetsSchema } from '#widgets/helpers/schema'
import { createDefaultWidgets } from './factory'

export function migrateWidgets(json: any): any {
  if (Array.isArray(json)) {
    return json.map(item => {
      if (item && item.data && item.data.propsData) {
        const props = item.data.propsData
        if ('dateRange' in props && !('date' in props)) {
          const newProps = { ...props, date: props.dateRange }
          delete newProps.dateRange
          return {
            ...item,
            data: {
              ...item.data,
              propsData: newProps,
            },
          }
        }
      }
      return item
    })
  }
  return json
}

export function getWidgets(): IWidgetNode[] {
  let widgets: IWidgetNode[] = []
  const json = storageService.getWidgets()
  if (json) {
    const migrated = migrateWidgets(json)
    const ret = widgetsSchema.safeParse(migrated)
    if (ret.success) {
      widgets = ret.data
      if (JSON.stringify(json) !== JSON.stringify(migrated)) {
        storageService.setWidgets(widgets)
      }
    } else {
      console.warn('Local config parse error', ret.error)
      setTimeout(() => {
        toast.error(i18n.t('message.parseError'))
      }, 100)
    }
  } else {
    widgets = createDefaultWidgets()
  }
  return widgets
}

export function generateBasename(widgets: IWidgetNode[]) {
  const basicInfo = widgets.find(item => item.type === 'BasicInfo')
  if (basicInfo) {
    const { name } = basicInfo.data.propsData
    return `${name.replace(/\s+/g, '_')}_resume_stack`
  }
  return ''
}

export * from './factory'
export * from './schema'
