import { backgrounds, channels, common, inspector, modes, sampleBar, toolbar, viewer } from './app'
import { alignErrors, csv, files, importing, info as exif, main, project } from './core'
import { batch, figure, fit, metricsTable, videoMetrics } from './tools'
import { datasetDialog, exporter, groups, info } from './dialogs'
import { align, diff, empty, media, metrics, shortcuts, timeline, transport, urlDialog } from './panels'
import { guide } from './guide'

export const messages = { common, modes, channels, backgrounds, toolbar, sampleBar, viewer, inspector, media, transport, timeline, empty, urlDialog, diff, shortcuts, align, metrics, info, exporter, datasetDialog, groups, metricsTable, batch, figure, alignErrors, files, exif, importing, csv, project, main, videoMetrics, fit, guide } as const
