import { describe, it, expect } from 'vitest'
import { exportData, exportFilename, writeExportFile } from './generic'
import type { ExportColumn } from './generic'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

describe('exportData', () => {
  const columns: ExportColumn<{ name: string; age: number }>[] = [
    { key: 'name', header: 'Name' },
    { key: 'age', header: 'Age' },
  ]

  const data = [
    { name: 'Alice', age: 30 },
    { name: 'Bob', age: 25 },
  ]

  it('generates CSV with headers and rows', async () => {
    const result = await exportData(data, columns, 'test', 'csv')
    expect(result.extension).toBe('csv')
    expect(result.contentType).toBe('text/csv; charset=utf-8')
    const text = result.buffer.toString('utf-8')
    expect(text).toContain('Name,Age')
    expect(text).toContain('Alice,30')
    expect(text).toContain('Bob,25')
  })

  it('generates XLSX with correct content type', async () => {
    const result = await exportData(data, columns, 'test', 'xlsx')
    expect(result.extension).toBe('xlsx')
    expect(result.contentType).toContain('spreadsheetml')
    // XLSX is a zip: magic bytes PK
    expect(result.buffer[0]).toBe(0x50)
    expect(result.buffer[1]).toBe(0x4b)
  })

  it('applies custom format function', async () => {
    const cols: ExportColumn<{ name: string; price: number }>[] = [
      { key: 'name', header: 'Name' },
      { key: 'price', header: 'Price', format: (r) => `${r.price.toLocaleString()}đ` },
    ]
    const items = [{ name: 'Book', price: 100000 }]
    const result = await exportData(items, cols, 'test', 'csv')
    expect(result.buffer.toString('utf-8')).toContain('100,000đ')
  })

  it('handles empty data', async () => {
    const result = await exportData([], columns, 'test', 'csv')
    expect(result.extension).toBe('csv')
    expect(result.buffer).toBeDefined()
  })

  it('quotes CSV fields containing commas or quotes', async () => {
    const cols: ExportColumn<{ note: string }>[] = [{ key: 'note', header: 'Note' }]
    const result = await exportData([{ note: 'has "quotes", commas' }], cols, 'test', 'csv')
    expect(result.buffer.toString('utf-8')).toContain('"has ""quotes"", commas"')
  })
})

describe('writeExportFile', () => {
  const columns: ExportColumn<Record<string, unknown>>[] = [
    { key: 'name', header: 'Name' },
    { key: 'qty', header: 'Qty' },
  ]

  async function* rows(count: number) {
    for (let i = 0; i < count; i++) yield { name: `row ${i}`, qty: i }
  }

  it('streams CSV rows to disk and returns the row count', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'export-test-'))
    try {
      const filePath = join(dir, 'rows.csv')
      const count = await writeExportFile({ filePath, format: 'csv', columns, rows: rows(1200) })
      expect(count).toBe(1200)
      const text = await readFile(filePath, 'utf8')
      expect(text).toContain('Name,Qty\r\n')
      expect(text).toContain('row 1199,1199')
      expect(text.trim().split('\n')).toHaveLength(1201)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('streams XLSX rows to a valid zip file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'export-test-'))
    try {
      const filePath = join(dir, 'rows.xlsx')
      const count = await writeExportFile({ filePath, format: 'xlsx', columns, rows: rows(100) })
      expect(count).toBe(100)
      const bytes = await readFile(filePath)
      expect(bytes[0]).toBe(0x50)
      expect(bytes[1]).toBe(0x4b)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})


describe('exportFilename', () => {
  it('generates filename with date', () => {
    const result = exportFilename('products', 'csv')
    expect(result).toMatch(/^products_\d{4}-\d{2}-\d{2}\.csv$/)
  })

  it('generates xlsx extension', () => {
    const result = exportFilename('orders', 'xlsx')
    expect(result).toMatch(/^orders_\d{4}-\d{2}-\d{2}\.xlsx$/)
  })
})
