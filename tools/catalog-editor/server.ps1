param(
    [ValidateRange(1, 65535)]
    [int]$Port = 8765
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$script:RepositoryRoot = [System.IO.Path]::GetFullPath((Join-Path (Join-Path $PSScriptRoot "..") ".."))
$script:ImagesRoot = [System.IO.Path]::GetFullPath((Join-Path (Join-Path $script:RepositoryRoot "assets") "images"))
$script:PagesRoot = [System.IO.Path]::GetFullPath((Join-Path $script:RepositoryRoot "pages"))
$script:Utf8 = New-Object System.Text.UTF8Encoding($false)
$script:AllowedImageExtensions = @(".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif")
$randomBytes = New-Object byte[] 12
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($randomBytes)
$script:AccessToken = [Convert]::ToBase64String($randomBytes).TrimEnd("=").Replace("+", "-").Replace("/", "_")

function Test-PrivateAddress {
    param([System.Net.IPAddress]$Address)

    if ($Address.IsIPv4MappedToIPv6) {
        $Address = $Address.MapToIPv4()
    }
    if ([System.Net.IPAddress]::IsLoopback($Address)) {
        return $true
    }
    if ($Address.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork) {
        $bytes = $Address.GetAddressBytes()
        return ($bytes[0] -eq 10) `
            -or ($bytes[0] -eq 172 -and $bytes[1] -ge 16 -and $bytes[1] -le 31) `
            -or ($bytes[0] -eq 192 -and $bytes[1] -eq 168)
    }
    if ($Address.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetworkV6) {
        $bytes = $Address.GetAddressBytes()
        return ($bytes[0] -band 0xFE) -eq 0xFC
    }
    return $false
}

function Get-LanAddresses {
    $addresses = New-Object System.Collections.Generic.List[string]
    foreach ($adapter in [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
        if ($adapter.OperationalStatus -ne [System.Net.NetworkInformation.OperationalStatus]::Up) {
            continue
        }
        foreach ($unicast in $adapter.GetIPProperties().UnicastAddresses) {
            $address = $unicast.Address
            if ($address.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork `
                -and (Test-PrivateAddress $address) `
                -and -not [System.Net.IPAddress]::IsLoopback($address)) {
                $value = $address.ToString()
                if (-not $addresses.Contains($value)) {
                    $addresses.Add($value)
                }
            }
        }
    }
    return $addresses.ToArray()
}

function Read-HttpRequest {
    param([System.IO.Stream]$Stream)

    $headerBytes = New-Object "System.Collections.Generic.List[byte]"
    while ($true) {
        $nextByte = $Stream.ReadByte()
        if ($nextByte -lt 0) {
            if ($headerBytes.Count -eq 0) {
                return $null
            }
            throw "The client closed the connection before sending complete headers."
        }
        $headerBytes.Add([byte]$nextByte)
        $count = $headerBytes.Count
        if ($count -gt 16384) {
            throw "Request headers exceed the allowed size."
        }
        if ($count -ge 4 -and $headerBytes[$count - 4] -eq 13 -and $headerBytes[$count - 3] -eq 10 -and $headerBytes[$count - 2] -eq 13 -and $headerBytes[$count - 1] -eq 10) {
            break
        }
    }

    $headerText = [System.Text.Encoding]::ASCII.GetString($headerBytes.ToArray(), 0, $headerBytes.Count - 4)
    $lines = $headerText -split "`r`n"
    $requestLine = $lines[0] -split " ", 3
    if ($requestLine.Count -ne 3) {
        throw "The HTTP request line is invalid."
    }

    $headers = @{}
    foreach ($line in $lines | Select-Object -Skip 1) {
        $separator = $line.IndexOf(":")
        if ($separator -le 0) {
            throw "An HTTP header is invalid."
        }
        $name = $line.Substring(0, $separator).Trim()
        $value = $line.Substring($separator + 1).Trim()
        $headers[$name] = $value
    }
    if ($headers.ContainsKey("Transfer-Encoding")) {
        throw "Chunked request bodies are not supported."
    }

    $bodyLength = 0
    if ($headers.ContainsKey("Content-Length") -and -not [int]::TryParse($headers["Content-Length"], [ref]$bodyLength)) {
        throw "The Content-Length header is invalid."
    }
    if ($bodyLength -lt 0 -or $bodyLength -gt 26214400) {
        throw "The request body exceeds the 25 MB limit."
    }

    $body = New-Object byte[] $bodyLength
    $offset = 0
    while ($offset -lt $bodyLength) {
        $read = $Stream.Read($body, $offset, $bodyLength - $offset)
        if ($read -le 0) {
            throw "The request body ended unexpectedly."
        }
        $offset += $read
    }

    return [pscustomobject]@{
        Method = $requestLine[0].ToUpperInvariant()
        Target = $requestLine[1]
        Headers = $headers
        Body = $body
    }
}

function Send-Response {
    param(
        [System.IO.Stream]$Stream,
        [int]$StatusCode,
        [byte[]]$Body,
        [string]$ContentType = "application/json; charset=utf-8",
        [hashtable]$ExtraHeaders = @{}
    )

    $reason = switch ($StatusCode) {
        200 { "OK" }
        302 { "Found" }
        400 { "Bad Request" }
        401 { "Unauthorized" }
        403 { "Forbidden" }
        404 { "Not Found" }
        405 { "Method Not Allowed" }
        409 { "Conflict" }
        413 { "Payload Too Large" }
        415 { "Unsupported Media Type" }
        500 { "Internal Server Error" }
        default { "Response" }
    }
    $headers = @(
        "HTTP/1.1 $StatusCode $reason",
        "Content-Type: $ContentType",
        "Content-Length: $($Body.Length)",
        "Connection: close",
        "Cache-Control: no-store",
        "X-Content-Type-Options: nosniff",
        "Referrer-Policy: no-referrer",
        "Content-Security-Policy: default-src 'self'; img-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
    )
    foreach ($key in $ExtraHeaders.Keys) {
        $headers += "${key}: $($ExtraHeaders[$key])"
    }
    $headerBytes = [System.Text.Encoding]::ASCII.GetBytes(($headers -join "`r`n") + "`r`n`r`n")
    $Stream.Write($headerBytes, 0, $headerBytes.Length)
    if ($Body.Length -gt 0) {
        $Stream.Write($Body, 0, $Body.Length)
    }
    $Stream.Flush()
}

function Send-Json {
    param(
        [System.IO.Stream]$Stream,
        [int]$StatusCode,
        [object]$Value
    )

    $json = ConvertTo-Json -InputObject $Value -Depth 12 -Compress
    Send-Response -Stream $Stream -StatusCode $StatusCode -Body $script:Utf8.GetBytes($json)
}

function Send-Error {
    param(
        [System.IO.Stream]$Stream,
        [int]$StatusCode,
        [string]$Message
    )

    Send-Json -Stream $Stream -StatusCode $StatusCode -Value @{ error = $Message }
}

function Parse-Query {
    param([string]$Query)

    $values = @{}
    foreach ($part in $Query.TrimStart("?").Split("&")) {
        if (-not $part) {
            continue
        }
        $pair = $part.Split("=", 2)
        $key = [Uri]::UnescapeDataString($pair[0].Replace("+", " "))
        $value = ""
        if ($pair.Count -gt 1) {
            $value = [Uri]::UnescapeDataString($pair[1].Replace("+", " "))
        }
        $values[$key] = $value
    }
    return $values
}

function Test-RequestOrigin {
    param([object]$Request)

    $origin = $Request.Headers["Origin"]
    $hostHeader = $Request.Headers["Host"]
    if (-not $origin -or -not $hostHeader) {
        return $false
    }
    return [string]::Equals($origin, "http://$hostHeader", [System.StringComparison]::OrdinalIgnoreCase)
}

function Test-RequestToken {
    param([object]$Request)

    $authorization = $Request.Headers["Authorization"]
    if (-not $authorization -or -not $authorization.StartsWith("Bearer ", [System.StringComparison]::OrdinalIgnoreCase)) {
        return $false
    }
    $provided = $authorization.Substring(7)
    if ($provided.Length -ne $script:AccessToken.Length) {
        return $false
    }
    $difference = 0
    for ($index = 0; $index -lt $provided.Length; $index++) {
        $difference = $difference -bor ([int][char]$provided[$index] -bxor [int][char]$script:AccessToken[$index])
    }
    return $difference -eq 0
}

function Get-CatalogFile {
    param([string]$FileName)

    if ($FileName -notmatch "^catalogo-[a-z0-9_-]+\.json$") {
        throw "The catalog filename is invalid."
    }
    $dataDirectory = Join-Path $script:RepositoryRoot "data"
    $dataItem = Get-Item -LiteralPath $dataDirectory -Force
    if (-not $dataItem.PSIsContainer -or ($dataItem.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
        throw "The data directory is not a regular directory."
    }
    $path = [System.IO.Path]::GetFullPath((Join-Path $dataDirectory $FileName))
    $prefix = [System.IO.Path]::GetFullPath($dataDirectory).TrimEnd([char[]]@("\", "/")) + [System.IO.Path]::DirectorySeparatorChar
    if (-not $path.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "The catalog path is outside the data directory."
    }
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        throw "The requested catalog does not exist."
    }
    $item = Get-Item -LiteralPath $path -Force
    if (($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
        throw "Catalog symbolic links are not supported."
    }
    return $path
}

function Test-ImageReference {
    param([string]$Value)

    if (-not $Value.StartsWith("/assets/images/")) {
        return $false
    }
    $relative = $Value.Substring("/assets/images/".Length)
    $parts = $relative.Split("/")
    return $parts.Count -gt 0 -and -not ($parts | Where-Object { -not $_ -or $_ -eq "." -or $_ -eq ".." -or $_.Contains("\") })
}

function Assert-Catalog {
    param([string]$Json)

    $catalog = ConvertFrom-Json -InputObject $Json -ErrorAction Stop
    if ($catalog -isnot [System.Management.Automation.PSCustomObject]) {
        throw "The catalog must be a JSON object."
    }
    $sectionsProperty = $catalog.PSObject.Properties["sections"]
    $noticeProperty = $catalog.PSObject.Properties["notice"]
    $hasSections = $null -ne $sectionsProperty
    $hasNotice = $null -ne $noticeProperty -and $null -ne $noticeProperty.Value
    if (-not $hasSections -and -not $hasNotice) {
        throw "The catalog must contain sections or a notice."
    }
    if ($hasSections -and $sectionsProperty.Value -isnot [System.Array]) {
        throw "The catalog sections must be a JSON array."
    }

    $ids = New-Object "System.Collections.Generic.HashSet[string]" ([System.StringComparer]::Ordinal)
    $sections = @()
    if ($hasSections) {
        $sections = @($sectionsProperty.Value)
    }
    foreach ($section in $sections) {
        if ($section -isnot [System.Management.Automation.PSCustomObject]) {
            throw "Every catalog section must be a JSON object."
        }
        $productsProperty = $section.PSObject.Properties["products"]
        if ($null -eq $productsProperty -or $productsProperty.Value -isnot [System.Array]) {
            throw "Every catalog section must contain a products array."
        }
        foreach ($product in $productsProperty.Value) {
            if ($product -isnot [System.Management.Automation.PSCustomObject]) {
                throw "Every product must be a JSON object."
            }
            $idProperty = $product.PSObject.Properties["id"]
            $titleProperty = $product.PSObject.Properties["title"]
            $imageProperty = $product.PSObject.Properties["image"]
            $availableProperty = $product.PSObject.Properties["available"]
            $visibleProperty = $product.PSObject.Properties["visible"]
            if ($null -eq $idProperty `
                -or [string]::IsNullOrWhiteSpace([string]$idProperty.Value) `
                -or $null -eq $titleProperty `
                -or [string]::IsNullOrWhiteSpace([string]$titleProperty.Value) `
                -or $null -eq $imageProperty `
                -or -not (Test-ImageReference ([string]$imageProperty.Value)) `
                -or $null -eq $availableProperty `
                -or $availableProperty.Value -isnot [bool] `
                -or $null -eq $visibleProperty `
                -or $visibleProperty.Value -isnot [bool]) {
                throw "Every product must have a valid id, title, image, available, and visible value."
            }
            if (-not $ids.Add([string]$idProperty.Value)) {
                throw "Product IDs must be unique within a catalog."
            }
        }
    }
    if ($hasNotice) {
        $noticeTitle = $noticeProperty.Value.PSObject.Properties["title"]
        $noticeImage = $noticeProperty.Value.PSObject.Properties["image"]
        if ($null -eq $noticeTitle -or [string]::IsNullOrWhiteSpace([string]$noticeTitle.Value) `
            -or $null -eq $noticeImage -or -not (Test-ImageReference ([string]$noticeImage.Value))) {
            throw "The catalog notice must have a title and a valid image."
        }
    }
}

function Get-ImageFilePath {
    param([string]$ImagePath)

    if (-not $ImagePath.StartsWith("/assets/images/")) {
        throw "The image path must be under assets/images."
    }
    $relative = $ImagePath.Substring("/assets/images/".Length)
    $parts = $relative.Split("/")
    if ($parts.Count -eq 0 -or ($parts | Where-Object { -not $_ -or $_ -eq "." -or $_ -eq ".." -or $_.Contains("\") -or $_.Contains(":") })) {
        throw "The image path is invalid."
    }

    $path = $script:ImagesRoot
    for ($index = 0; $index -lt $parts.Count; $index++) {
        $path = Join-Path $path $parts[$index]
        if (Test-Path -LiteralPath $path) {
            $item = Get-Item -LiteralPath $path -Force
            if (($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
                throw "Image symbolic links are not supported."
            }
            if ($index -lt ($parts.Count - 1) -and -not $item.PSIsContainer) {
                throw "The image path contains a non-directory component."
            }
        }
    }

    $fullPath = [System.IO.Path]::GetFullPath($path)
    $prefix = $script:ImagesRoot.TrimEnd([char[]]@("\", "/")) + [System.IO.Path]::DirectorySeparatorChar
    if (-not $fullPath.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "The image path is outside assets/images."
    }
    return $fullPath
}

function Get-SiteAssetFilePath {
    param([string]$AssetPath)

    if (-not $AssetPath.StartsWith("/assets/")) {
        throw "The requested asset is outside assets/."
    }
    $relativePath = $AssetPath.Substring("/assets/".Length)
    $parts = $relativePath.Split("/")
    if ($parts.Count -lt 2 -or $parts[0] -notin @("css", "js", "images") `
        -or ($parts | Where-Object { -not $_ -or $_ -eq "." -or $_ -eq ".." -or $_.Contains("\") -or $_.Contains(":") })) {
        throw "The asset path is invalid."
    }

    $path = Join-Path $script:RepositoryRoot "assets"
    for ($index = 0; $index -lt $parts.Count; $index++) {
        $path = Join-Path $path $parts[$index]
        if (Test-Path -LiteralPath $path) {
            $item = Get-Item -LiteralPath $path -Force
            if (($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
                throw "Asset symbolic links are not supported."
            }
            if ($index -lt ($parts.Count - 1) -and -not $item.PSIsContainer) {
                throw "The asset path contains a non-directory component."
            }
        }
    }

    $fullPath = [System.IO.Path]::GetFullPath($path)
    $assetsRoot = Join-Path $script:RepositoryRoot "assets"
    $prefix = $assetsRoot.TrimEnd([char[]]@("\", "/")) + [System.IO.Path]::DirectorySeparatorChar
    if (-not $fullPath.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "The asset path is outside assets/."
    }
    if (-not (Test-Path -LiteralPath $fullPath -PathType Leaf)) {
        throw "The requested asset does not exist."
    }

    $extension = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
    $allowedExtensions = switch ($parts[0]) {
        "css" { @(".css") }
        "js" { @(".js") }
        "images" { @(".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif", ".svg") }
    }
    if ($allowedExtensions -notcontains $extension) {
        throw "The asset file type is not supported."
    }
    return $fullPath
}

function Get-ImageEntries {
    param(
        [string]$Directory,
        [string]$RelativeDirectory = ""
    )

    $images = New-Object System.Collections.Generic.List[object]
    foreach ($entryPath in [System.IO.Directory]::GetFileSystemEntries($Directory)) {
        $entry = Get-Item -LiteralPath $entryPath -Force
        if (($entry.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
            continue
        }
        if ($entry.PSIsContainer) {
            $childRelative = if ($RelativeDirectory) { "$RelativeDirectory/$($entry.Name)" } else { $entry.Name }
            foreach ($child in @(Get-ImageEntries -Directory $entry.FullName -RelativeDirectory $childRelative)) {
                [void]$images.Add($child)
            }
            continue
        }
        $extension = $entry.Extension.ToLowerInvariant()
        if ($script:AllowedImageExtensions -notcontains $extension) {
            continue
        }
        $relativePath = if ($RelativeDirectory) { "$RelativeDirectory/$($entry.Name)" } else { $entry.Name }
        [void]$images.Add([pscustomobject]@{
            path = "/assets/images/$relativePath"
            name = $entry.Name
            relativePath = $relativePath
        })
    }
    return $images.ToArray()
}

function Test-ImageIsReferenced {
    param([string]$FileName)

    $searchFiles = New-Object System.Collections.Generic.List[string]
    $dataDirectory = Join-Path $script:RepositoryRoot "data"
    foreach ($file in Get-ChildItem -LiteralPath $dataDirectory -Filter "catalogo-*.json" -File) {
        if (($file.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -eq 0) {
            $searchFiles.Add($file.FullName)
        }
    }
    foreach ($filePath in @(
        (Join-Path $script:RepositoryRoot "index.html"),
        (Join-Path $script:RepositoryRoot "pages"),
        (Join-Path (Join-Path $script:RepositoryRoot "assets") "css"),
        (Join-Path (Join-Path $script:RepositoryRoot "assets") "js")
    )) {
        if (-not (Test-Path -LiteralPath $filePath)) {
            continue
        }
        $item = Get-Item -LiteralPath $filePath -Force
        if (($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
            continue
        }
        if ($item.PSIsContainer) {
            foreach ($file in Get-ChildItem -LiteralPath $filePath -Recurse -File -Include *.html, *.css, *.js) {
                if (($file.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -eq 0) {
                    $searchFiles.Add($file.FullName)
                }
            }
        } elseif (($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -eq 0) {
            $searchFiles.Add($item.FullName)
        }
    }

    foreach ($filePath in $searchFiles) {
        $source = [System.IO.File]::ReadAllText($filePath)
        if ($source.IndexOf($FileName, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
            return $true
        }
    }
    return $false
}

function Get-MimeType {
    param([string]$Extension)

    switch ($Extension.ToLowerInvariant()) {
        ".html" { return "text/html; charset=utf-8" }
        ".css" { return "text/css; charset=utf-8" }
        ".js" { return "application/javascript; charset=utf-8" }
        ".json" { return "application/json; charset=utf-8" }
        ".png" { return "image/png" }
        ".jpg" { return "image/jpeg" }
        ".jpeg" { return "image/jpeg" }
        ".webp" { return "image/webp" }
        ".gif" { return "image/gif" }
        ".avif" { return "image/avif" }
        ".svg" { return "image/svg+xml" }
        default { return "application/octet-stream" }
    }
}

function Assert-RepositoryLayout {
    foreach ($relativePath in @("data", "assets", "assets/images", "pages")) {
        $path = $script:RepositoryRoot
        foreach ($segment in $relativePath.Split("/")) {
            $path = Join-Path $path $segment
        }
        if (-not (Test-Path -LiteralPath $path -PathType Container)) {
            throw "Required repository directory is missing: $relativePath"
        }
        $item = Get-Item -LiteralPath $path -Force
        if (-not $item.PSIsContainer -or ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
            throw "Symbolic links are not supported for repository data directories: $relativePath"
        }
    }
}

function Handle-Request {
    param(
        [System.IO.Stream]$Stream,
        [System.Net.IPAddress]$RemoteAddress,
        [object]$Request
    )

    if (-not (Test-PrivateAddress $RemoteAddress)) {
        Send-Error -Stream $Stream -StatusCode 403 -Message "Only private-network clients are allowed."
        return
    }
    $hostHeader = $Request.Headers["Host"]
    if (-not $hostHeader) {
        Send-Error -Stream $Stream -StatusCode 403 -Message "A valid Host header is required."
        return
    }
    try {
        $hostUri = [Uri]::new("http://$hostHeader")
        $hostAddress = $null
        $hostIsAllowed = $hostUri.Port -eq $Port -and (
            ([System.Net.IPAddress]::TryParse($hostUri.Host, [ref]$hostAddress) -and (Test-PrivateAddress $hostAddress)) `
                -or $hostUri.Host -eq "localhost"
        )
    } catch {
        $hostIsAllowed = $false
    }
    if (-not $hostIsAllowed) {
        Send-Error -Stream $Stream -StatusCode 403 -Message "Only a private IP address or localhost may be used."
        return
    }

    if (-not $Request.Target.StartsWith("/") -or $Request.Target.StartsWith("//")) {
        Send-Error -Stream $Stream -StatusCode 400 -Message "The request target is invalid."
        return
    }
    $uri = [Uri]::new("http://localhost$($Request.Target)")
    $path = [Uri]::UnescapeDataString($uri.AbsolutePath)
    $query = Parse-Query $uri.Query

    $sitePreviewRequested = $path -eq "/" -and $query["preview"] -ceq "site"
    if (($path -eq "/" -and -not $sitePreviewRequested) -or $path -eq "/tools/catalog-editor" -or $path -eq "/tools/catalog-editor/") {
        Send-Response -Stream $Stream -StatusCode 302 -Body ([byte[]]@()) -ContentType "text/plain; charset=utf-8" -ExtraHeaders @{ Location = "/tools/catalog-editor/index.html?server=1" }
        return
    }
    if ($path -eq "/tools/catalog-editor/index.html" -and $query["server"] -ne "1") {
        Send-Response -Stream $Stream -StatusCode 302 -Body ([byte[]]@()) -ContentType "text/plain; charset=utf-8" -ExtraHeaders @{ Location = "/tools/catalog-editor/index.html?server=1" }
        return
    }

    if ($path.StartsWith("/api/")) {
        if (-not (Test-RequestToken $Request)) {
            Send-Error -Stream $Stream -StatusCode 401 -Message "Enter the access code shown in the server terminal."
            return
        }
        if ($Request.Method -in @("POST", "PUT", "DELETE") -and -not (Test-RequestOrigin $Request)) {
            Send-Error -Stream $Stream -StatusCode 403 -Message "Cross-origin changes are not allowed."
            return
        }

        if ($path -ceq "/api/catalogs" -and $Request.Method -ceq "GET") {
            $files = @(Get-ChildItem -LiteralPath (Join-Path $script:RepositoryRoot "data") -Filter "catalogo-*.json" -File |
                Where-Object { $_.Name -match "^catalogo-[a-z0-9_-]+\.json$" -and ($_.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -eq 0 } |
                ForEach-Object { $_.Name } |
                Sort-Object)
            Send-Json -Stream $Stream -StatusCode 200 -Value $files
            return
        }

        if ($path -ceq "/api/catalog" -and $Request.Method -in @("GET", "PUT")) {
            try {
                $filePath = Get-CatalogFile -FileName $query["file"]
            } catch {
                Send-Error -Stream $Stream -StatusCode 404 -Message $_.Exception.Message
                return
            }
            if ($Request.Method -ceq "GET") {
                Send-Response -Stream $Stream -StatusCode 200 -Body ([System.IO.File]::ReadAllBytes($filePath)) -ContentType "application/json; charset=utf-8"
                return
            }
            if ($Request.Body.Length -gt 1048576) {
                Send-Error -Stream $Stream -StatusCode 413 -Message "Catalog files must be smaller than 1 MB."
                return
            }
            if ($Request.Headers["Content-Type"] -notlike "application/json*") {
                Send-Error -Stream $Stream -StatusCode 415 -Message "Catalog updates must use application/json."
                return
            }
            $json = $script:Utf8.GetString($Request.Body)
            try {
                Assert-Catalog -Json $json
            } catch {
                Send-Error -Stream $Stream -StatusCode 400 -Message $_.Exception.Message
                return
            }
            $temporaryPath = Join-Path (Split-Path -Parent $filePath) (".catalog-" + [guid]::NewGuid().ToString("N") + ".tmp")
            try {
                [System.IO.File]::WriteAllText($temporaryPath, $json, $script:Utf8)
                Move-Item -LiteralPath $temporaryPath -Destination $filePath -Force
            } finally {
                if (Test-Path -LiteralPath $temporaryPath) {
                    Remove-Item -LiteralPath $temporaryPath -Force
                }
            }
            Send-Json -Stream $Stream -StatusCode 200 -Value @{ saved = $true }
            return
        }

        if ($path -ceq "/api/images" -and $Request.Method -ceq "GET") {
            if (-not (Test-Path -LiteralPath $script:ImagesRoot -PathType Container)) {
                Send-Error -Stream $Stream -StatusCode 404 -Message "The image directory does not exist."
                return
            }
            $images = @(Get-ImageEntries -Directory $script:ImagesRoot)
            Send-Json -Stream $Stream -StatusCode 200 -Value $images
            return
        }

        if ($path -ceq "/api/image" -and $Request.Method -ceq "GET") {
            try {
                $imagePath = Get-ImageFilePath -ImagePath $query["path"]
            } catch {
                Send-Error -Stream $Stream -StatusCode 400 -Message $_.Exception.Message
                return
            }
            if (-not (Test-Path -LiteralPath $imagePath -PathType Leaf)) {
                Send-Error -Stream $Stream -StatusCode 404 -Message "The image does not exist."
                return
            }
            $extension = [System.IO.Path]::GetExtension($imagePath).ToLowerInvariant()
            if ($script:AllowedImageExtensions -notcontains $extension) {
                Send-Error -Stream $Stream -StatusCode 415 -Message "The requested file is not a supported image."
                return
            }
            Send-Response -Stream $Stream -StatusCode 200 -Body ([System.IO.File]::ReadAllBytes($imagePath)) -ContentType (Get-MimeType $extension)
            return
        }

        if ($path -ceq "/api/image" -and $Request.Method -ceq "POST") {
            if ($Request.Body.Length -eq 0 -or $Request.Body.Length -gt 26214400) {
                Send-Error -Stream $Stream -StatusCode 413 -Message "Choose an image between 1 byte and 25 MB."
                return
            }
            $name = $query["name"]
            $folder = $query["folder"]
            if ($folder -notin @("", "Fotos") -or $name -notmatch "^[a-z0-9][a-z0-9._-]*\.(png|jpg|jpeg|webp|gif|avif)$") {
                Send-Error -Stream $Stream -StatusCode 400 -Message "The image filename or destination folder is invalid."
                return
            }
            $extension = [System.IO.Path]::GetExtension($name).ToLowerInvariant()
            if ($script:AllowedImageExtensions -notcontains $extension) {
                Send-Error -Stream $Stream -StatusCode 415 -Message "This image format is not supported."
                return
            }
            $targetDirectory = $script:ImagesRoot
            if ($folder -eq "Fotos") {
                $targetDirectory = Join-Path $targetDirectory "Fotos"
                if (-not (Test-Path -LiteralPath $targetDirectory)) {
                    New-Item -Path $targetDirectory -ItemType Directory | Out-Null
                }
                $directoryItem = Get-Item -LiteralPath $targetDirectory -Force
                if (-not $directoryItem.PSIsContainer -or ($directoryItem.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
                    Send-Error -Stream $Stream -StatusCode 400 -Message "The Fotos destination is not a regular directory."
                    return
                }
            }
            $baseName = [System.IO.Path]::GetFileNameWithoutExtension($name)
            $candidate = $name
            $suffix = 2
            while (Test-Path -LiteralPath (Join-Path $targetDirectory $candidate)) {
                $candidate = "$baseName-$suffix$extension"
                $suffix++
            }
            $destination = Join-Path $targetDirectory $candidate
            [System.IO.File]::WriteAllBytes($destination, $Request.Body)
            $relativePath = if ($folder) { "$folder/$candidate" } else { $candidate }
            Send-Json -Stream $Stream -StatusCode 200 -Value @{
                path = "/assets/images/$relativePath"
                name = $candidate
                relativePath = $relativePath
            }
            return
        }

        if ($path -ceq "/api/image" -and $Request.Method -ceq "DELETE") {
            $imagePath = $query["path"]
            if (-not $imagePath.StartsWith("/assets/images/Fotos/")) {
                Send-Json -Stream $Stream -StatusCode 200 -Value @{ status = "outside-product-folder" }
                return
            }
            try {
                $filePath = Get-ImageFilePath -ImagePath $imagePath
            } catch {
                Send-Error -Stream $Stream -StatusCode 400 -Message $_.Exception.Message
                return
            }
            if (-not (Test-Path -LiteralPath $filePath -PathType Leaf)) {
                Send-Error -Stream $Stream -StatusCode 404 -Message "The image does not exist."
                return
            }
            if (Test-ImageIsReferenced -FileName ([System.IO.Path]::GetFileName($filePath))) {
                Send-Json -Stream $Stream -StatusCode 200 -Value @{ status = "shared" }
                return
            }
            Remove-Item -LiteralPath $filePath -Force
            Send-Json -Stream $Stream -StatusCode 200 -Value @{ status = "deleted" }
            return
        }

        Send-Error -Stream $Stream -StatusCode 404 -Message "The API route does not exist."
        return
    }

    if ($Request.Method -ne "GET" -and $Request.Method -ne "HEAD") {
        Send-Error -Stream $Stream -StatusCode 405 -Message "Only GET and HEAD are allowed for static files."
        return
    }
    $staticFiles = @{
        "/tools/catalog-editor/index.html" = Join-Path $PSScriptRoot "index.html"
        "/tools/catalog-editor/app.js" = Join-Path $PSScriptRoot "app.js"
        "/tools/catalog-editor/styles.css" = Join-Path $PSScriptRoot "styles.css"
        "/tools/catalog-editor/preview-sync.js" = Join-Path $PSScriptRoot "preview-sync.js"
        "/index.html" = Join-Path $script:RepositoryRoot "index.html"
        "/tortasDoces" = Join-Path $script:PagesRoot "tortaDoce.html"
        "/tortasSalgadas" = Join-Path $script:PagesRoot "tortaSalgada.html"
        "/kitFesta" = Join-Path $script:PagesRoot "kitFesta.html"
        "/panificacao" = Join-Path $script:PagesRoot "paes.html"
        "/boloDaSemana" = Join-Path $script:PagesRoot "boloSemana.html"
        "/promocaoDaSemana" = Join-Path $script:PagesRoot "promoSemana.html"
        "/comoChegar" = Join-Path $script:PagesRoot "como-chegar.html"
        "/home" = Join-Path $script:PagesRoot "home.html"
    }
    $staticFilePath = $null
    $isSitePreview = $false
    if ($sitePreviewRequested) {
        $staticFilePath = $staticFiles["/index.html"]
        $isSitePreview = $true
    } elseif ($staticFiles.ContainsKey($path) -and $path -ne "/index.html") {
        $staticFilePath = $staticFiles[$path]
        $isSitePreview = -not $path.StartsWith("/tools/catalog-editor/")
    } elseif ($path -match "^/data/(catalogo-[a-z0-9_-]+\.json)$") {
        $catalogFileName = $Matches[1]
        try {
            $staticFilePath = Get-CatalogFile -FileName $catalogFileName
        } catch {
            Send-Error -Stream $Stream -StatusCode 404 -Message "The requested catalog does not exist."
            return
        }
    } elseif ($path.StartsWith("/assets/")) {
        try {
            $staticFilePath = Get-SiteAssetFilePath -AssetPath $path
        } catch {
            Send-Error -Stream $Stream -StatusCode 404 -Message "The requested public asset does not exist."
            return
        }
    }
    if (-not $staticFilePath) {
        Send-Error -Stream $Stream -StatusCode 404 -Message "The requested file does not exist."
        return
    }
    if (-not (Test-Path -LiteralPath $staticFilePath -PathType Leaf)) {
        Send-Error -Stream $Stream -StatusCode 404 -Message "The requested file does not exist."
        return
    }
    $staticFile = Get-Item -LiteralPath $staticFilePath -Force
    if ($staticFile.PSIsContainer -or ($staticFile.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
        Send-Error -Stream $Stream -StatusCode 404 -Message "The requested file does not exist."
        return
    }
    $body = [System.IO.File]::ReadAllBytes($staticFilePath)
    if ($isSitePreview) {
        $html = $script:Utf8.GetString($body)
        $closingBodyIndex = $html.LastIndexOf("</body>", [System.StringComparison]::OrdinalIgnoreCase)
        if ($closingBodyIndex -ge 0) {
            $html = $html.Insert($closingBodyIndex, '<script src="/tools/catalog-editor/preview-sync.js" defer></script>')
            $body = $script:Utf8.GetBytes($html)
        }
    }
    Send-Response -Stream $Stream -StatusCode 200 -Body $body -ContentType (Get-MimeType ([System.IO.Path]::GetExtension($staticFilePath)))
}

Assert-RepositoryLayout
$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Any, $Port)
try {
    $listener.Start()
} catch {
    throw "Could not start the editor server on port $Port. $($_.Exception.Message)"
}

$addresses = @(Get-LanAddresses)
Write-Host "Balduccis catalog editor is available at:"
Write-Host "  http://127.0.0.1:$Port/"
foreach ($address in $addresses) {
    Write-Host "  http://${address}:$Port/"
}
if ($addresses.Count -eq 0) {
    Write-Warning "No private IPv4 address was detected. Check your network connection."
}
Write-Host "Access code: $script:AccessToken"
Write-Host "Keep this terminal open while editing. Press Ctrl+C to stop the server."

try {
    while ($true) {
        $client = $listener.AcceptTcpClient()
        try {
            $stream = $client.GetStream()
            $request = Read-HttpRequest -Stream $stream
            if ($null -ne $request) {
                Handle-Request -Stream $stream -RemoteAddress $client.Client.RemoteEndPoint.Address -Request $request
            }
        } catch {
            Write-Warning $_.Exception.Message
            try {
                Send-Error -Stream $stream -StatusCode 400 -Message "The request could not be processed."
            } catch {
                Write-Verbose "The client disconnected before the error response could be sent."
            }
        } finally {
            $client.Close()
        }
    }
} finally {
    $listener.Stop()
}
