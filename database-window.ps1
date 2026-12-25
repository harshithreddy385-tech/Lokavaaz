param([switch]$Check)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()

function Read-LokavaazTable([string]$key) {
    if ($key -notmatch '^[a-z_]+$') { throw 'Invalid table name.' }
    $info = New-Object System.Diagnostics.ProcessStartInfo
    $info.FileName = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
    $info.WorkingDirectory = $PSScriptRoot
    $info.Arguments = "--no-warnings view-database.mjs --table $key"
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $info.StandardOutputEncoding = [Text.Encoding]::UTF8
    $process = [Diagnostics.Process]::Start($info)
    try {
        $json = $process.StandardOutput.ReadToEnd()
        $process.WaitForExit()
        if ($process.ExitCode -ne 0) { throw 'Could not open data\lokavaaz.sqlite. Run start.cmd once to create the database.' }
        return ConvertFrom-Json -InputObject $json
    } finally { $process.Dispose() }
}

function Get-LokavaazColor([string]$html) { return [Drawing.ColorTranslator]::FromHtml($html) }
function New-LokavaazFont([single]$size, [string]$style='Regular') {
    return [Drawing.Font]::new('Segoe UI', $size, [Drawing.FontStyle]$style)
}
function New-LokavaazLabel([string]$text, [single]$size, [string]$color, [string]$style='Regular') {
    $label = New-Object Windows.Forms.Label
    $label.Text = $text
    $label.UseMnemonic = $false
    $label.AutoEllipsis = $true
    $label.ForeColor = Get-LokavaazColor $color
    $label.Font = New-LokavaazFont $size $style
    $label.TextAlign = 'MiddleLeft'
    $label.Dock = 'Fill'
    return $label
}
function New-LokavaazButton([string]$text) {
    $button = New-Object Windows.Forms.Button
    $button.Text = $text
    $button.Dock = 'Fill'
    $button.FlatStyle = 'Flat'
    $button.FlatAppearance.BorderSize = 0
    $button.UseVisualStyleBackColor = $false
    $button.Cursor = 'Hand'
    $button.Font = New-LokavaazFont 10.5 'Bold'
    return $button
}
function New-LokavaazLayout($columns, $rows) {
    $box = New-Object Windows.Forms.TableLayoutPanel
    $box.Dock = 'Fill'
    $box.Margin = [Windows.Forms.Padding]::new(0)
    $box.ColumnCount = $columns.Count
    $box.RowCount = $rows.Count
    foreach ($n in $columns) {
        $style = [Windows.Forms.ColumnStyle]::new('Absolute',$n)
        if ($n -eq 0) { $style = [Windows.Forms.ColumnStyle]::new('Percent',100) }
        [void]$box.ColumnStyles.Add($style)
    }
    foreach ($n in $rows) {
        $style = [Windows.Forms.RowStyle]::new('Absolute',$n)
        if ($n -eq 0) { $style = [Windows.Forms.RowStyle]::new('Percent',100) }
        [void]$box.RowStyles.Add($style)
    }
    return $box
}

$form = New-Object Windows.Forms.Form
$form.Text = 'Lokavaaz - Database Explorer'
$form.StartPosition = 'CenterScreen'
$form.ClientSize = [Drawing.Size]::new(1140,740)
$form.MinimumSize = [Drawing.Size]::new(820,590)
$form.BackColor = [Drawing.Color]::White
$form.Font = New-LokavaazFont 10
$form.ForeColor = Get-LokavaazColor '#183438'
$form.AutoScaleMode = 'Dpi'
$area = [Windows.Forms.Screen]::PrimaryScreen.WorkingArea
if ($form.Height -gt $area.Height -or $form.Width -gt $area.Width) { $form.WindowState='Maximized' }
$layout = New-LokavaazLayout @(188,0) @(84,0)
$form.Controls.Add($layout)

$top = New-LokavaazLayout @(0,156) @(36,26)
$layout.Controls.Add($top,0,0)
$layout.SetColumnSpan($top,2)
$top.Padding = [Windows.Forms.Padding]::new(20,10,18,10)
$top.BackColor = Get-LokavaazColor '#074C41'
$top.Controls.Add((New-LokavaazLabel 'Lokavaaz    /    Database Explorer' 15 '#FFFFFF' Bold),0,0)
$top.Controls.Add((New-LokavaazLabel ('SQLite    |    Read only    |    '+(Join-Path $PSScriptRoot 'data\lokavaaz.sqlite')) 9.5 '#C7EBE2'),0,1)
$refresh = New-LokavaazButton 'Refresh data'
$refresh.BackColor = Get-LokavaazColor '#D8F5ED'
$refresh.ForeColor = Get-LokavaazColor '#074C41'
$refresh.Margin = [Windows.Forms.Padding]::new(7,11,2,11)
$top.Controls.Add($refresh,1,0)
$top.SetRowSpan($refresh,2)

$menu = New-Object Windows.Forms.FlowLayoutPanel
$menu.FlowDirection = 'TopDown'
$menu.AutoScroll = $true
$menu.WrapContents = $false
$menu.Dock = 'Fill'
$menu.Padding = [Windows.Forms.Padding]::new(10,12,0,0)
$menu.Margin = [Windows.Forms.Padding]::new(0)
$menu.BackColor = Get-LokavaazColor '#F1F6F5'
$layout.Controls.Add($menu,0,1)

$main = New-LokavaazLayout @(0,260) @(52,38,0,34,122)
$main.Padding = [Windows.Forms.Padding]::new(16,10,16,14)
$layout.Controls.Add($main,1,1)
$title = New-LokavaazLabel 'Users' 15 '#153D37' Bold
$main.Controls.Add($title,0,0)
$searchBox = New-LokavaazLayout @(61,0) @(0)
$searchBox.Controls.Add((New-LokavaazLabel 'Search' 10 '#405955'),0,0)
$search = New-Object Windows.Forms.TextBox
$search.Font = New-LokavaazFont 11
$search.Anchor = 'Left, Right'
$search.AccessibleName = 'Search this table'
$searchBox.Controls.Add($search,1,0)
$main.Controls.Add($searchBox,1,0)
$help = New-LokavaazLabel '' 9.5 '#48605D'
$main.Controls.Add($help,0,1)
$main.SetColumnSpan($help,2)
$grid = New-Object Windows.Forms.DataGridView
$grid.Dock = 'Fill'
$grid.ReadOnly = $true
$grid.AllowUserToAddRows = $false
$grid.AllowUserToDeleteRows = $false
$grid.AllowUserToResizeRows = $false
$grid.AllowUserToOrderColumns = $true
$grid.RowHeadersVisible = $false
$grid.MultiSelect = $false
$grid.SelectionMode = 'FullRowSelect'
$grid.BackgroundColor = [Drawing.Color]::White
$grid.BorderStyle = 'None'
$grid.CellBorderStyle = 'SingleHorizontal'
$grid.GridColor = Get-LokavaazColor '#E4EBEB'
$grid.RowTemplate.Height = 34
$grid.ColumnHeadersHeightSizeMode = 'DisableResizing'
$grid.ColumnHeadersHeight = 39
$grid.EnableHeadersVisualStyles = $false
$grid.ColumnHeadersBorderStyle = 'None'
$grid.ColumnHeadersDefaultCellStyle.BackColor = Get-LokavaazColor '#E2EEEB'
$grid.ColumnHeadersDefaultCellStyle.ForeColor = Get-LokavaazColor '#214F44'
$grid.ColumnHeadersDefaultCellStyle.Font = New-LokavaazFont 10 Bold
$grid.ColumnHeadersDefaultCellStyle.WrapMode = 'False'
$grid.DefaultCellStyle.SelectionBackColor = Get-LokavaazColor '#08775D'
$grid.DefaultCellStyle.SelectionForeColor = [Drawing.Color]::White
$grid.DefaultCellStyle.Padding = [Windows.Forms.Padding]::new(5,0,4,0)
$grid.AlternatingRowsDefaultCellStyle.BackColor = Get-LokavaazColor '#F8FAFB'
$main.Controls.Add($grid,0,2)
$main.SetColumnSpan($grid,2)
$counter = New-LokavaazLabel '' 9.5 '#405955' Bold
$main.Controls.Add($counter,0,3)
$main.SetColumnSpan($counter,2)
$details = New-Object Windows.Forms.TextBox
$details.Multiline = $true
$details.ReadOnly = $true
$details.BackColor = Get-LokavaazColor '#F3F7F6'
$details.ForeColor = Get-LokavaazColor '#173732'
$details.Dock = 'Fill'
$details.BorderStyle = 'None'
$details.ScrollBars = 'Vertical'
$details.Font = New-LokavaazFont 10.5
$main.Controls.Add($details,0,4)
$main.SetColumnSpan($details,2)

function Set-LokavaazDetail {
    if ($null -eq $grid.CurrentRow -or $null -eq $grid.CurrentRow.DataBoundItem) {
        $details.Text = 'No matching rows.'
        return
    }
    $active = $grid.CurrentRow.DataBoundItem.Row
    if ($null -eq $active) { return }
    $lines = foreach ($column in $active.Table.Columns) {
        $value = [string]$active[$column.ColumnName]
        if ($value.Length -eq 0) { $value = '-' }
        $column.ColumnName + '    ' + $value
    }
    $details.Lines = [string[]]$lines
}
function Set-LokavaazSearch {
    if ($null -eq $script:table) { return }
    $text = $search.Text.Trim()
    $filter = ''
    if ($text.Length -gt 0) {
        $term = [regex]::Replace($text, "['*%\[\]]", { param($match)
            if ($match.Value -eq "'") { return "''" }
            return '['+$match.Value+']'
        })
        $parts = foreach ($col in $script:table.Columns) {
            "Convert(["+$col.ColumnName+"], 'System.String') LIKE '%"+$term+"%'"
        }
        $filter = $parts -join ' OR '
    }
    $script:table.DefaultView.RowFilter = $filter
    $counter.Text = "$($script:table.DefaultView.Count) of $($script:table.Rows.Count) rows     |     Selected row details"
    Set-LokavaazDetail
}
function Show-LokavaazTable([string]$key) {
    $form.UseWaitCursor = $true
    try {
        $response = Read-LokavaazTable $key
        $next = New-Object System.Data.DataTable
        foreach ($name in $response.columns) {
            $type = [string]
            if ($name -in @('ID','Post ID','User ID','Members','Posts','Valid sessions','Record','Votes','Support','Oppose','Bookmarks','Bytes','Progress','Budget','Cost','Public ID')) { $type = [long] }
            [void]$next.Columns.Add($name,$type)
        }
        foreach ($item in $response.rows) {
            $row = $next.NewRow()
            foreach ($name in $response.columns) {
                if ($null -ne $item.$name) { $row[$name] = $item.$name }
            }
            $next.Rows.Add($row)
        }
        $script:currentKey = $key
        $script:table = $next
        $title.Text = $response.label+'    /    '+$response.key
        $help.Text = $response.hint
        $grid.DataSource = $null
        $grid.DataSource = $next.DefaultView
        foreach ($col in $grid.Columns) {
            $col.SortMode = 'Automatic'
            $col.Width = [Math]::Min(310,[Math]::Max(72,$col.GetPreferredWidth('DisplayedCells', $true)+13))
        }
        foreach ($item in $menu.Controls) {
            $item.BackColor = $menu.BackColor
            $item.ForeColor = Get-LokavaazColor '#385755'
            if ($item.Tag -eq $key) {
                $item.BackColor = Get-LokavaazColor '#CCEAE0'
                $item.ForeColor = Get-LokavaazColor '#07543F'
            }
        }
        Set-LokavaazSearch
        return $response.list
    } finally { $form.UseWaitCursor = $false }
}
function Open-LokavaazTable([string]$key) {
    try {
        if ($script:currentKey -ne $key) { $search.Clear() }
        [void](Show-LokavaazTable $key)
    } catch {
        [void][Windows.Forms.MessageBox]::Show($form, $_.Exception.Message, 'Lokavaaz')
    }
}
$grid.Add_SelectionChanged({ Set-LokavaazDetail })
$search.Add_TextChanged({ Set-LokavaazSearch })
$refresh.Add_Click({ Open-LokavaazTable $script:currentKey })
$form.Add_KeyDown({
    if ($_.KeyCode -eq 'F5') { Open-LokavaazTable $script:currentKey }
    if ($_.Control -and $_.KeyCode -eq 'F') { $search.Focus(); $search.SelectAll() }
})
$form.KeyPreview = $true
try {
    $items = Show-LokavaazTable 'users'
    foreach ($item in $items) {
        $choice = New-LokavaazButton $item.label
        $choice.Dock = 'None'
        $choice.Width = 150
        $choice.Height = 40
        $choice.TextAlign = 'MiddleLeft'
        $choice.Padding = [Windows.Forms.Padding]::new(9,0,0,0)
        $choice.Tag = $item.name
        $choice.BackColor = $menu.BackColor
        $choice.ForeColor = Get-LokavaazColor '#385755'
        if ($item.name -eq 'users') {
            $choice.BackColor = Get-LokavaazColor '#CCEAE0'
            $choice.ForeColor = Get-LokavaazColor '#07543F'
        }
        $choice.Add_Click({ Open-LokavaazTable $this.Tag })
        $menu.Controls.Add($choice)
    }
    if ($Check) {
        if ($items.Count -ne 10) { throw 'Expected ten tables.' }
        foreach ($item in $items) {
            [void](Show-LokavaazTable $item.name)
            if ($grid.Columns.Count -ne $script:table.Columns.Count -or $grid.Rows.Count -ne $script:table.Rows.Count) { throw 'Grid binding failed' }
            if ($grid.Rows.Count -and ($details.Text.Length -eq 0 -or $details.Text -eq 'No matching rows.')) { throw 'Detail pane missing' }
            Write-Output ($item.label+'   '+$grid.Rows.Count+' rows')
            $search.Text = "unlikely[%]*'example"
            if ($grid.Rows.Count -ne 0) { throw 'Search failed' }
            $search.Clear()
        }
    } else {
        $form.Add_Shown({
            $form.Activate()
            [void]$grid.Focus()
            [Console]::WriteLine("Database Explorer ready. Visible = $($form.Visible). Loaded $($grid.Rows.Count) rows.")
        })
        [Windows.Forms.Application]::Run($form)
    }
} catch {
    if ($Check) { throw }
    [void][Windows.Forms.MessageBox]::Show($_.Exception.Message,'Lokavaaz')
    exit 1
} finally { $form.Dispose() }
