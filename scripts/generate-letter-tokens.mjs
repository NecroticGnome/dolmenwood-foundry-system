/* global process */
/**
 * Generates placeholder tokens A–Z for each theme: the theme's title letter colour on its title
 * background, in a circle the size of the default token's (fits the dynamic token ring).
 * Needs ImageMagick 7 (`magick`).
 *
 * Usage: node scripts/generate-letter-tokens.mjs <path to Winona font>
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'

const font = process.argv[2]
if (!font) throw new Error('Usage: node scripts/generate-letter-tokens.mjs <font file>')

const SIZE = 512
const RADIUS = SIZE / 3
const OUT = 'assets/tokens/placeholder'
mkdirSync(OUT, { recursive: true })

// each theme's title colours, from its [data-dolmen-theme="..."] block
const css = readFileSync('styles/variables.css', 'utf8')
const themes = [...css.matchAll(/\[data-dolmen-theme="(\w+)"\]\s*{([^}]*)}/g)].map(([, name, body]) => ({
	name,
	text: body.match(/--dolmen-color-title:\s*(#\w+)/)[1],
	background: body.match(/--dolmen-color-title-background:\s*(#\w+)/)[1]
}))

for (const { name, text, background } of themes) {
	for (let code = 65; code <= 90; code++) {
		const letter = String.fromCharCode(code)
		const c = SIZE / 2
		execFileSync('magick', [
			'-size', `${SIZE}x${SIZE}`, 'xc:none',
			'-fill', background, '-draw', `circle ${c},${c} ${c},${c - RADIUS}`,
			'-font', font, '-pointsize', String(RADIUS * 1.3), '-fill', text,
			'-gravity', 'center', '-annotate', '+0+0', letter,
			'-quality', '90', `${OUT}/${letter.toLowerCase()}_${name}.webp`
		])
	}
	console.log(name)
}
