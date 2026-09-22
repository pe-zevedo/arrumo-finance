$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$files = Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot '../outputs/income-separation') -Filter '*.xlsx' -File
foreach ($file in $files) {
    $archive = [IO.Compression.ZipFile]::OpenRead($file.FullName)
    try {
        $parts = 0
        foreach ($entry in $archive.Entries) {
            if ($entry.FullName -notmatch '\.(xml|rels)$') { continue }
            $reader = [IO.StreamReader]::new($entry.Open())
            try { [xml]$xml = $reader.ReadToEnd() } finally { $reader.Dispose() }
            $parts++
            if ($entry.FullName -match '^xl/worksheets/sheet\d+\.xml$') {
                $ns = [Xml.XmlNamespaceManager]::new($xml.NameTable)
                $ns.AddNamespace('s', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main')
                $references = [Collections.Generic.HashSet[string]]::new()
                foreach ($cell in $xml.SelectNodes('//s:sheetData/s:row/s:c', $ns)) {
                    if (-not $references.Add($cell.r)) { throw "Duplicate cell $($cell.r) in $($file.Name)" }
                    if ($cell.ParentNode.r -ne ($cell.r -replace '\D', '')) { throw "Incorrect cell row $($cell.r)" }
                }
            }
        }
        Write-Output "$($file.Name): $parts XML parts parsed, no duplicate or misplaced cells."
    } finally { $archive.Dispose() }
}
