import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

export type FuncionExportada = {
  archivo: string;
  nombre: string;
  parametros: ts.NodeArray<ts.ParameterDeclaration>;
  /** Identificadores que la funcion usa, directos o via funciones locales del mismo archivo. */
  usa: Set<string>;
  /** Idem, pero solo los que son llamados. */
  llama: Set<string>;
};

export function listarArchivos(dir: string, ext: RegExp): string[] {
  const salida: string[] = [];
  for (const nombre of readdirSync(dir)) {
    if (nombre === "node_modules" || nombre === ".next" || nombre === "__tests__") continue;
    const ruta = join(dir, nombre);
    if (statSync(ruta).isDirectory()) salida.push(...listarArchivos(ruta, ext));
    else if (ext.test(nombre) && !/\.test\.tsx?$/.test(nombre)) salida.push(ruta);
  }
  return salida.sort();
}

export function parsear(ruta: string): ts.SourceFile {
  return ts.createSourceFile(ruta, readFileSync(ruta, "utf8"), ts.ScriptTarget.Latest, true, ruta.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

/** Modulos que importa el archivo, tal como estan escritos. */
export function importaciones(fuente: ts.SourceFile): string[] {
  return fuente.statements
    .filter(ts.isImportDeclaration)
    .map((i) => (i.moduleSpecifier as ts.StringLiteral).text);
}

export function importaDb(fuente: ts.SourceFile): boolean {
  return importaciones(fuente).some((m) => m === "@/lib/db" || /(^|\/)db$/.test(m));
}

type Cuerpo = { nombre: string; exportada: boolean; parametros: ts.NodeArray<ts.ParameterDeclaration>; nodo: ts.Node };

function funcionesDe(fuente: ts.SourceFile): Cuerpo[] {
  const lista: Cuerpo[] = [];
  const exportada = (n: ts.Node) =>
    ts.canHaveModifiers(n) && (ts.getModifiers(n) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  for (const s of fuente.statements) {
    if (ts.isFunctionDeclaration(s) && s.name && s.body) {
      lista.push({ nombre: s.name.text, exportada: exportada(s), parametros: s.parameters, nodo: s.body });
    } else if (ts.isVariableStatement(s)) {
      for (const d of s.declarationList.declarations) {
        const init = d.initializer;
        if (ts.isIdentifier(d.name) && init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) {
          lista.push({ nombre: d.name.text, exportada: exportada(s), parametros: init.parameters, nodo: init.body });
        }
      }
    }
  }
  return lista;
}

function identificadores(nodo: ts.Node): { usa: Set<string>; llama: Set<string> } {
  const usa = new Set<string>();
  const llama = new Set<string>();
  const visitar = (n: ts.Node) => {
    if (ts.isIdentifier(n)) usa.add(n.text);
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) llama.add(n.expression.text);
    ts.forEachChild(n, visitar);
  };
  visitar(nodo);
  return { usa, llama };
}

/** Funciones del archivo con sus identificadores, cerrando la relacion sobre llamadas locales. */
export function funcionesDelArchivo(ruta: string): FuncionExportada[] {
  const fuente = parsear(ruta);
  const funciones = funcionesDe(fuente);
  const base = new Map(funciones.map((f) => [f.nombre, identificadores(f.nodo)]));
  const cerrar = (nombre: string): { usa: Set<string>; llama: Set<string> } => {
    const usa = new Set<string>();
    const llama = new Set<string>();
    const pendientes = [nombre];
    const vistos = new Set<string>();
    while (pendientes.length) {
      const actual = pendientes.pop()!;
      if (vistos.has(actual)) continue;
      vistos.add(actual);
      const ids = base.get(actual);
      if (!ids) continue;
      ids.usa.forEach((i) => usa.add(i));
      ids.llama.forEach((i) => llama.add(i));
      for (const i of ids.usa) if (base.has(i)) pendientes.push(i);
    }
    return { usa, llama };
  };
  return funciones
    .filter((f) => f.exportada)
    .map((f) => ({ archivo: ruta, nombre: f.nombre, parametros: f.parametros, ...cerrar(f.nombre) }));
}

export function primerParametroEsContexto(f: FuncionExportada): boolean {
  const p = f.parametros[0];
  return !!p && !!p.type && p.type.getText().includes("ContextoGrupo");
}
