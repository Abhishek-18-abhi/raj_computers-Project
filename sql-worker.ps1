param(
    [string]$ConnectionString = "Server=(localdb)\MSSQLLocalDB;Database=classesDB;Integrated Security=True;"
)

[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$conn = New-Object System.Data.SqlClient.SqlConnection($ConnectionString)
$conn.Open()

function Ensure-Open {
    if ($conn.State -ne [System.Data.ConnectionState]::Open) {
        try { $conn.Close() } catch {}
        $conn.Open()
    }
}

while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    if ([string]::IsNullOrWhiteSpace($line)) { continue }

    $reqId = $null
    try {
        $req = $line | ConvertFrom-Json
        $reqId = $req.id

        Ensure-Open

        $cmd = $conn.CreateCommand()
        $cmd.CommandText = [string]$req.sql

        if ($null -ne $req.params) {
            foreach ($prop in $req.params.PSObject.Properties) {
                $paramName = "@" + $prop.Name
                $val = $prop.Value
                if ($null -eq $val) {
                    $null = $cmd.Parameters.AddWithValue($paramName, [DBNull]::Value)
                } else {
                    $null = $cmd.Parameters.AddWithValue($paramName, $val)
                }
            }
        }

        $adapter = New-Object System.Data.SqlClient.SqlDataAdapter($cmd)
        $table = New-Object System.Data.DataTable
        $affected = $adapter.Fill($table)

        $rows = New-Object System.Collections.ArrayList
        foreach ($row in $table.Rows) {
            $obj = @{}
            foreach ($col in $table.Columns) {
                $val = $row[$col.ColumnName]
                if ($val -is [DBNull]) {
                    $obj[$col.ColumnName] = $null
                } elseif ($val -is [DateTime]) {
                    $obj[$col.ColumnName] = $val.ToString("o")
                } else {
                    $obj[$col.ColumnName] = $val
                }
            }
            $null = $rows.Add($obj)
        }

        $resp = @{
            id = $reqId
            rows = @($rows.ToArray())
            rowsAffected = $affected
            error = $null
        } | ConvertTo-Json -Compress -Depth 6
        [Console]::Out.WriteLine($resp)
        [Console]::Out.Flush()
    } catch {
        $errResp = @{
            id = $reqId
            rows = @()
            rowsAffected = 0
            error = $_.Exception.Message
        } | ConvertTo-Json -Compress -Depth 4
        [Console]::Out.WriteLine($errResp)
        [Console]::Out.Flush()
    }
}

try { $conn.Close() } catch {}
