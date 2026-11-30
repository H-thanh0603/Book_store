import ExcelJS from 'exceljs'
import { createWriteStream } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

export type ExportFormat = 'csv' | 'xlsx'

export type ExportColumn<T> = {
  key: string
  header: string
  format?: (value: T) => string | number | null
}

function cellValue<T extends Record<string, unknown>>(
  col: ExportColumn<T>,
  item: T,
): string | number {
  if (col.format) return col.format(item) ?? ''
  return ((item as Record<string, unknown>)[col.key] as string | number) ?? ''
}

/** Quote a CSV field per RFC 4180. */
function csvField(value: string | number): string {
  const s = String(value)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/**
 * Export an array of data to CSV or Excel format.
 * Returns a Buffer that can be sent as a file download response.
 */
export async function exportData<T extends Record<string, unknown>>(
  data: T[],
  columns: ExportColumn<T>[],
  filename: string,
  format: ExportFormat = 'csv',
): Promise<{ buffer: Buffer; contentType: string; extension: string }> {
  const rows = data.map((item) => columns.map((col) => cellValue(col, item)))

  if (format === 'csv') {
    // ponytail: no BOM — add if Excel users report utf-8 mojibake
    const lines = [
      columns.map((c) => csvField(c.header)).join(','),
      ...rows.map((r) => r.map(csvField).join(',')),
    ]
    return {
      buffer: Buffer.from(lines.join('\r\n'), 'utf-8'),
      contentType: 'text/csv; charset=utf-8',
      extension: 'csv',
    }
  }

  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Data')
  ws.addRow(columns.map((c) => c.header))
  for (const r of rows) ws.addRow(r)
  // Auto-size: header length vs first 100 row values (same heuristic as old xlsx impl)
  columns.forEach((col, i) => {
    ws.getColumn(i + 1).width = Math.max(
      col.header.length,
      ...rows.map((r) => String(r[i] ?? '').length).slice(0, 100),
    )
  })

  return {
    buffer: Buffer.from(await wb.xlsx.writeBuffer()),
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    extension: 'xlsx',
  }
}

// Stream rows directly to disk for async exports. The synchronous export path
// intentionally materializes ≤10k rows; background jobs may walk 200k rows and
// must not keep either the dataset or the output file in memory.
export async function writeExportFile<T extends Record<string, unknown>>(input: {
  filePath: string
  format: ExportFormat
  columns: ExportColumn<T>[]
  rows: AsyncIterable<T>
}): Promise<number> {
  if (input.format === 'csv') return writeCsvFile(input)
  return writeXlsxFile(input)
}

async function writeCsvFile<T extends Record<string, unknown>>(input: {
  filePath: string
  columns: ExportColumn<T>[]
  rows: AsyncIterable<T>
}): Promise<number> {
  let rowCount = 0
  const columns = input.columns
  async function* lines() {
    yield `${columns.map((c) => csvField(c.header)).join(',')}\r\n`
    let pending: string[] = []
    for await (const item of input.rows) {
      rowCount++
      pending.push(`${columns.map((col) => csvField(cellValue(col, item))).join(',')}\r\n`)
      if (pending.length >= 100) {
        yield pending.join('')
        pending = []
      }
    }
    if (pending.length) yield pending.join('')
  }
  await pipeline(Readable.from(lines()), createWriteStream(input.filePath))
  return rowCount
}

async function writeXlsxFile<T extends Record<string, unknown>>(input: {
  filePath: string
  columns: ExportColumn<T>[]
  rows: AsyncIterable<T>
}): Promise<number> {
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
    filename: input.filePath,
    useStyles: false,
    useSharedStrings: false,
  })
  const worksheet = workbook.addWorksheet('Data')
  worksheet.addRow(input.columns.map((c) => c.header)).commit()

  let rowCount = 0
  let failure: unknown = null
  try {
    for await (const item of input.rows) {
      worksheet.addRow(input.columns.map((col) => cellValue(col, item))).commit()
      rowCount++
    }
  } catch (error) {
    failure = error
  }

  // Even a failed iteration must close the zip/file handles. The partial file
  // is deleted by the caller, but leaving the archiver open would leak the worker.
  try {
    worksheet.commit()
    await workbook.commit()
  } catch (error) {
    failure ??= error
  }
  if (failure) throw failure
  return rowCount
}

/**
 * Generate a filename with date and extension.
 */
export function exportFilename(base: string, format: ExportFormat): string {
  const date = new Date().toISOString().slice(0, 10)
  return `${base}_${date}.${format}`
}
