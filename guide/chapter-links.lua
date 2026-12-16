-- Points links to another chapter's file (best-months.md) at that
-- chapter's heading. --file-scope gives each heading an id prefixed with
-- its file path (chapters__best-months.md__best-month-calculation).
-- A link to a heading in another chapter (viewfinder.md#some-heading)
-- goes to that heading (Issue #496).
function Pandoc(doc)
  local chapters = {}
  doc.blocks:walk({
    Header = function(h)
      local file = h.identifier:match("([%w%-]+%.md)__")
      if h.level == 1 and file and not chapters[file] then
        chapters[file] = h.identifier
      end
    end
  })
  return doc:walk({
    Link = function(link)
      local file, anchor = link.target:match("^([%w%-]+%.md)#(.+)$")
      local id = chapters[file or link.target]
      if id and anchor then
        link.target = "#" .. id:match("^(.*__)") .. anchor
        return link
      elseif id then
        link.target = "#" .. id
        return link
      end
    end
  })
end
