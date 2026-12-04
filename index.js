"use strict"
const sqlite = require('node:sqlite')
const Database = sqlite.Database ?? sqlite.DatabaseSync
const fs = require('fs')
const path = require('path')
let db = null

function normalizeValue(value) {
    if (value === undefined) return null
    if (typeof value === 'boolean') return value ? 1 : 0
    return value
}

function isPlainObject(value) {
    if (value === null || typeof value !== 'object') return false
    if (Array.isArray(value) || ArrayBuffer.isView(value)) return false
    const proto = Object.getPrototypeOf(value)
    return proto === Object.prototype || proto === null
}

function executeStatement(stmt, method, params) {
    if (params === undefined) {
        return stmt[method]()
    }
    if (Array.isArray(params)) {
        return stmt[method](...params.map(normalizeValue))
    }
    if (isPlainObject(params)) {
        const normalized = {}
        for (const [key, value] of Object.entries(params)) {
            normalized[key] = normalizeValue(value)
        }
        return stmt[method](normalized)
    }
    return stmt[method](normalizeValue(params))
}

function toPlainObject(row) {
    return row ? { ...row } : row
}

async function openDatabase(filename, options = {}) {
    db = new Database(filename, {
        enableForeignKeyConstraints: false,
        enableDoubleQuotedStringLiterals: true,
        ...options
    })
}
async function createFromSchema(filename) {
    if (!db) {
        throw new Error("No database")
    }
    if (!fs.existsSync(filename)) {
        throw new Error(`Schema file ${filename} does not exist`)
    }
    const schema = fs.readFileSync(filename, 'utf8')
    db.exec(schema)
}
async function closeDatabase() {
    try {
        // Close the database connection
        db.close()
        console.log('Database connection closed')
    } catch (err) {
        console.error('Error closing database:', err)
    }
}
async function insert(sql, params) {
    if (!db) {
        throw ("No database")
    }
    const results = executeStatement(db.prepare(`INSERT INTO ${sql}`), 'run', params)
    return results.lastInsertRowid
}
async function update(sql, params) {
    if (!db) {
        throw ("No database")
    }
    const results = executeStatement(db.prepare(`UPDATE ${sql}`), 'run', params)
    return results.changes
}
async function selectAll(sql, params) {
    if (!db) {
        throw ("No database")
    }
    const rows = executeStatement(db.prepare(`SELECT ${sql}`), 'all', params)
    return rows.map(toPlainObject)
}
async function selectOne(sql, params) {
    if (!db) {
        throw ("No database")
    }
    const row = executeStatement(db.prepare(`SELECT ${sql}`), 'get', params)
    return toPlainObject(row)
}
async function selectValue(sql, params) {
    if (!db) {
        throw ("No database")
    }
    const row = executeStatement(db.prepare(`SELECT ${sql}`), 'get', params)
    if (!row) {
        return undefined
    }
    const [firstColumnValue] = Object.values(row)
    return firstColumnValue
}
async function deleteWhere(sql, params) {
    if (!db) {
        throw ("No database")
    }
    executeStatement(db.prepare(`DELETE FROM ${sql}`), 'run', params)
}
async function truncate(table) {
    if (!db) {
        throw ("No database")
    }
    db.prepare(`DELETE FROM ${table}`).run()
}
async function runMigrationFile(filename, verbose = false) {
    const migrations = fs.readFileSync(filename, 'utf8')
    const statements = migrations.split(';')
    for (const statement of statements) {
        if (statement.trim() === '') {
            continue
        }
        try {
            db.exec(statement)
            if (verbose) {
                console.log("Migration applied: " + statement)
            }
        } catch (e) {
            if (verbose) {
                console.log("Migration already applied: " + statement)
            }
        }
    }
}
async function runMigrationsFolder(folder, verbose = false) {
    if (!fs.existsSync(folder)) {
        throw new Error(`Migrations folder ${folder} does not exist`)
    }
    const stat = fs.statSync(folder)
    if (!stat.isDirectory()) {
        throw new Error(`${folder} is not a directory`)
    }
    const files = fs.readdirSync(folder)
    const sqlFiles = files
        .filter(file => !file.startsWith('.') && file.toLowerCase().endsWith('.sql'))
        .sort((a, b) => a.localeCompare(b))

    for (const file of sqlFiles) {
        const fullPath = path.join(folder, file)
        const fileStat = fs.statSync(fullPath)
        if (fileStat.isFile()) {
            await runMigrationFile(fullPath, verbose)
        }
    }
}
async function runMigrations(filenameOrFolder, verbose = false) {
    if (typeof filenameOrFolder === 'object' && filenameOrFolder !== null) {
        if (filenameOrFolder.folder || filenameOrFolder.directory) {
            return await runMigrationsFolder(filenameOrFolder.folder || filenameOrFolder.directory, verbose)
        }
        if (filenameOrFolder.file || filenameOrFolder.filename) {
            return await runMigrationFile(filenameOrFolder.file || filenameOrFolder.filename, verbose)
        }
    }
    if (fs.existsSync(filenameOrFolder)) {
        const stat = fs.statSync(filenameOrFolder)
        if (stat.isDirectory()) {
            return await runMigrationsFolder(filenameOrFolder, verbose)
        }
    }
    return await runMigrationFile(filenameOrFolder, verbose)
}

/* Undocumented stuff. Here be dragons! */
async function rawSelect(sql, params) {
    if (!db) {
        throw ("No database")
    }
    const rows = executeStatement(db.prepare(sql), 'all', params)
    return rows.map(toPlainObject)
}
async function getPreparedStatement(sql) {
    if (!db) {
        throw ("No database")
    }
    return db.prepare(sql)
}
async function runPreparedStatement(statement, params, info) {
    if (!db) {
        throw ("No database")
    }
    try {
        return executeStatement(statement, 'run', params)
    } catch (e) {
        throw ("Unexpected error when running prepared statement " + info)
    }
}
async function m2m(table1, table2, id1, id2, linked) {
    if (linked) {
        const sql = `${table1}_${table2}s (${table1}_id, ${table2}_id) VALUES (?, ?)`
        try {
            await insert(sql, [id1, id2])
        } catch (e) {
            console.warn(e)
            //unique constraint failed
        }
    } else {
        //delete
        const sql = `DELETE FROM ${table1}_${table2}s WHERE ${table1}_id=? AND ${table2}_id=?`
        try {
            executeStatement(db.prepare(sql), 'run', [id1, id2])
        } catch (e) {
            console.warn(e)
            //could this fail?
        }
    }
}



module.exports = {
    closeDatabase,
    createFromSchema,
    deleteWhere,
    getPreparedStatement,
    runPreparedStatement,
    rawSelect,
    insert,
    m2m,
    openDatabase,
    get raw() {
        return db
    },
    runMigrations,
    runMigrationsFolder,
    runMigrationFolder: runMigrationsFolder,
    runMigrationsFromFolder: runMigrationsFolder,
    selectAll,
    selectOne,
    selectValue,
    update,
    truncate
}