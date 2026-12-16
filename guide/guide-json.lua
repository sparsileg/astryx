-- pandoc custom writer: the User Guide as JSON for the in-app guide
-- (Issue #496, after Kansha's). build-guide.sh runs it after
-- chapter-links.lua, with --file-scope, on the same chapters as the PDF.
--
-- Output:
--   { source, chapters = [ { id, title, label, appendix, html,
--       sections = [ { id, title, level, text } ] } ] }
--
-- source is the hash build-guide.sh made of what the guide was built
-- from, which tests/guide-json.test.js checks. Ids are
-- "<chapter file>/<heading id>" (getting-started/add-your-location); a
-- chapter's own id is its file name (getting-started). A chapter's first
-- section is its text before the first subheading, under the chapter's
-- id. Section text is plain text for search. Screenshots (::: shot with
-- src/help/images/<id>.png) are pictures at help/images/<id>.png, sized
-- in the HTML so the page doesn't move as they load. The callout boxes
-- keep their titles. The build fails on a duplicate id.

local kinds = { tip = 'Astryx Tip', why = 'Why this matters', note = 'Note' }

-- chapters__getting-started.md__settings -> getting-started/settings; a
-- chapter's first heading -> getting-started.
local chapter_ids = {}
local function clean(id)
  local file, rest = id:match('^chapters__([%w%-]+)%.md__(.*)$')
  if not file then return id end
  if chapter_ids[id] then return file end
  return file .. '/' .. rest
end

local function escape(s)
  return (s:gsub('&', '&amp;'):gsub('<', '&lt;'):gsub('"', '&quot;'))
end

-- A PNG's width and height, from its header; nil when it isn't there.
local function png_size(path)
  local f = io.open(path, 'rb')
  if not f then return nil end
  local head = f:read(24)
  f:close()
  if not head or #head < 24 then return nil end
  return string.unpack('>I4I4', head, 17)
end

local function div(d)
  local id = d.identifier:match('([^_]+)$') or ''
  for _, class in ipairs(d.classes) do
    if class == 'shot' then
      local width, height = png_size('../src/help/images/' .. id .. '.png')
      -- A screenshot still to be taken: nothing to show.
      if not width then return {} end
      local img = string.format(
        '<figure class="shot"><img alt="%s" src="help/images/%s.png" width="%d" height="%d" loading="lazy"><figcaption>',
        escape(pandoc.utils.stringify(d.content)), id, width, height)
      local blocks = pandoc.List({ pandoc.RawBlock('html', img) })
      blocks:extend(d.content)
      blocks:insert(pandoc.RawBlock('html', '</figcaption></figure>'))
      return blocks
    end
    if kinds[class] then
      local title = d.attributes.title or kinds[class]
      local blocks = pandoc.List({ pandoc.RawBlock('html',
        '<aside class="callout ' .. class .. '"><p class="callout-title">' .. escape(title) .. '</p>') })
      blocks:extend(d.content)
      blocks:insert(pandoc.RawBlock('html', '</aside>'))
      return blocks
    end
  end
end

local plain_opts = pandoc.WriterOptions({ wrap_text = 'wrap-none' })
local function plain(blocks)
  -- One line; table rules dropped.
  local text = pandoc.write(pandoc.Pandoc(blocks), 'plain', plain_opts)
  return (text:gsub('%-%-%-+', ' '):gsub('%s+', ' '):gsub('^ ', ''):gsub(' $', ''))
end

function Writer(doc, opts)
  for _, b in ipairs(doc.blocks) do
    if b.t == 'Header' and b.level == 1 then chapter_ids[b.identifier] = true end
  end
  doc = doc:walk({
    Div = div,
    Header = function(h) h.identifier = clean(h.identifier); return h end,
    Link = function(l)
      if l.target:sub(1, 1) == '#' then l.target = '#' .. clean(l.target:sub(2)) end
      return l
    end,
  })

  local chapters, seen = {}, {}
  local number, letter = 0, 0
  local chapter, section
  local function close_section()
    if section then
      section.text = plain(section.blocks)
      section.blocks = nil
    end
  end
  local function new_section(id, title, level)
    close_section()
    if seen[id] then error('guide-json.lua: duplicate id ' .. id) end
    seen[id] = true
    section = { id = id, title = title, level = level, blocks = pandoc.List() }
    chapter.sections[#chapter.sections + 1] = section
  end
  local function close_chapter()
    close_section()
    if chapter then
      chapter.html = pandoc.write(pandoc.Pandoc(chapter.blocks), 'html5')
      chapter.blocks = nil
      chapters[#chapters + 1] = chapter
    end
    section = nil
  end

  for _, b in ipairs(doc.blocks) do
    if b.t == 'Header' and b.level == 1 then
      close_chapter()
      -- As appendices.lua: the first {.appendix} chapter and every one after
      local appendix = b.classes:includes('appendix') or letter > 0
      local label
      if appendix then
        letter = letter + 1
        label = string.char(64 + letter)
      else
        number = number + 1
        label = tostring(number)
      end
      chapter = {
        id = b.identifier, title = pandoc.utils.stringify(b.content),
        label = label, appendix = appendix, sections = {}, blocks = pandoc.List({ b }),
      }
      new_section(b.identifier, chapter.title, 1)
    elseif chapter then
      chapter.blocks:insert(b)
      if b.t == 'Header' then
        new_section(b.identifier, pandoc.utils.stringify(b.content), b.level)
      else
        section.blocks:insert(b)
      end
    end
  end
  close_chapter()

  local source = opts.variables and opts.variables.source
  return pandoc.json.encode({ source = source and tostring(source) or '', chapters = chapters })
end
