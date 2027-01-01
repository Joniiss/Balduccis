param(
    [ValidateRange(1, 65535)]
    [int]$Port = 8000
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$root = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$rootPrefix = $root.TrimEnd([char[]]@("\", "/")) + [System.IO.Path]::DirectorySeparatorChar
$routes = @(
    [pscustomobject]@{ Path = "/tortasDoces"; File = "pages\tortaDoce.html" },
    [pscustomobject]@{ Path = "/tortasSalgadas"; File = "pages\tortaSalgada.html" },
    [pscustomobject]@{ Path = "/kitFesta"; File = "pages\kitFesta.html" },
    [pscustomobject]@{ Path = "/panificacao"; File = "pages\paes.html" },
    [pscustomobject]@{ Path = "/boloDaSemana"; File = "pages\boloSemana.html" },
    [pscustomobject]@{ Path = "/promocaoDaSemana"; File = "pages\promoSemana.html" },
    [pscustomobject]@{ Path = "/comoChegar"; File = "pages\como-chegar.html" },
    [pscustomobject]@{ Path = "/home"; File = "pages\home.html" }
)
$legacyRoutes = @(
    [pscustomobject]@{ Path = "/index.html"; Destination = "/" },
    [pscustomobject]@{ Path = "/pages"; Destination = "/" },
    [pscustomobject]@{ Path = "/pages/"; Destination = "/" },
    [pscustomobject]@{ Path = "/home.html"; Destination = "/home" },
    [pscustomobject]@{ Path = "/tortaDoce.html"; Destination = "/tortasDoces" },
    [pscustomobject]@{ Path = "/tortaSalgada.html"; Destination = "/tortasSalgadas" },
    [pscustomobject]@{ Path = "/kitFesta.html"; Destination = "/kitFesta" },
    [pscustomobject]@{ Path = "/paes.html"; Destination = "/panificacao" },
    [pscustomobject]@{ Path = "/boloSemana.html"; Destination = "/boloDaSemana" },
    [pscustomobject]@{ Path = "/promoSemana.html"; Destination = "/promocaoDaSemana" },
    [pscustomobject]@{ Path = "/como-chegar.html"; Destination = "/comoChegar" },
    [pscustomobject]@{ Path = "/pages/home.html"; Destination = "/home" },
    [pscustomobject]@{ Path = "/pages/tortaDoce.html"; Destination = "/tortasDoces" },
    [pscustomobject]@{ Path = "/pages/tortaSalgada.html"; Destination = "/tortasSalgadas" },
    [pscustomobject]@{ Path = "/pages/kitFesta.html"; Destination = "/kitFesta" },
    [pscustomobject]@{ Path = "/pages/paes.html"; Destination = "/panificacao" },
    [pscustomobject]@{ Path = "/pages/boloSemana.html"; Destination = "/boloDaSemana" },
    [pscustomobject]@{ Path = "/pages/promoSemana.html"; Destination = "/promocaoDaSemana" },
    [pscustomobject]@{ Path = "/pages/como-chegar.html"; Destination = "/comoChegar" }
)

function Send-Response {
    param(
        [System.Net.HttpListenerContext]$Context,
        [int]$StatusCode,
        [byte[]]$Body,
        [string]$ContentType = "text/plain; charset=utf-8",
        [string]$Location
    )

    $response = $Context.Response
    $response.StatusCode = $StatusCode
    $response.ContentType = $ContentType
    $response.Headers["X-Content-Type-Options"] = "nosniff"
    $response.Headers["Cache-Control"] = "no-store"
    $response.ContentLength64 = $Body.Length
    if ($Location) {
        $response.RedirectLocation = $Location
    }

    try {
        if ($Context.Request.HttpMethod -ne "HEAD" -and $Body.Length -gt 0) {
            $response.OutputStream.Write($Body, 0, $Body.Length)
        }
    }
    catch [System.Net.HttpListenerException] {
        Write-Warning "A client disconnected while a response was being sent."
    }
    catch [System.IO.IOException] {
        Write-Warning "A client connection ended while a response was being sent."
    }
    finally {
        try {
            $response.Close()
        }
        catch [System.Net.HttpListenerException] {
            Write-Verbose "The client closed the response connection."
        }
    }
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://127.0.0.1:$Port/")
try {
    $listener.Start()
}
catch {
    throw "Could not start the local server on port $Port. $($_.Exception.Message)"
}

Write-Host "Balduccis local server: http://127.0.0.1:$Port/"
Write-Host "Press Ctrl+C to stop."

try {
    while ($listener.IsListening) {
        $context = $listener.GetContext()
        $request = $context.Request
        $path = [System.Uri]::UnescapeDataString($request.Url.AbsolutePath)

        if ($request.HttpMethod -ne "GET" -and $request.HttpMethod -ne "HEAD") {
            Send-Response -Context $context -StatusCode 405 -Body ([System.Text.Encoding]::UTF8.GetBytes("Method not allowed."))
            continue
        }

        $legacyRoute = $legacyRoutes | Where-Object { $_.Path -ceq $path } | Select-Object -First 1
        if ($legacyRoute) {
            $destination = $legacyRoute.Destination
            if ($request.Url.Query) {
                $destination += $request.Url.Query
            }
            Send-Response -Context $context -StatusCode 301 -Body ([byte[]]@()) -Location $destination
            continue
        }

        $routePath = $path.TrimEnd("/")
        $route = $routes | Where-Object { $_.Path -ceq $routePath } | Select-Object -First 1
        if ($route -and $path -cne $routePath) {
            $destination = $routePath + $request.Url.Query
            Send-Response -Context $context -StatusCode 301 -Body ([byte[]]@()) -Location $destination
            continue
        }

        if ($path -eq "/") {
            $relativePath = "index.html"
        }
        elseif ($route) {
            $relativePath = $route.File
        }
        else {
            $relativePath = $path.TrimStart("/").Replace("/", [System.IO.Path]::DirectorySeparatorChar)
        }

        $filePath = [System.IO.Path]::GetFullPath((Join-Path $root $relativePath))
        if (-not $filePath.StartsWith($rootPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
            Send-Response -Context $context -StatusCode 404 -Body ([System.Text.Encoding]::UTF8.GetBytes("Not found."))
            continue
        }

        $resolvedRelativePath = $filePath.Substring($rootPrefix.Length)
        $isPublicPath = $resolvedRelativePath -ceq "index.html" `
            -or $resolvedRelativePath.StartsWith("pages\", [System.StringComparison]::OrdinalIgnoreCase) `
            -or $resolvedRelativePath.StartsWith("data\", [System.StringComparison]::OrdinalIgnoreCase) `
            -or $resolvedRelativePath.StartsWith("assets\", [System.StringComparison]::OrdinalIgnoreCase)
        if (-not $isPublicPath -or -not [System.IO.File]::Exists($filePath)) {
            Send-Response -Context $context -StatusCode 404 -Body ([System.Text.Encoding]::UTF8.GetBytes("Not found."))
            continue
        }

        $contentType = switch ([System.IO.Path]::GetExtension($filePath).ToLowerInvariant()) {
            ".html" { "text/html; charset=utf-8" }
            ".css" { "text/css; charset=utf-8" }
            ".js" { "application/javascript; charset=utf-8" }
            ".json" { "application/json; charset=utf-8" }
            ".png" { "image/png" }
            ".jpg" { "image/jpeg" }
            ".jpeg" { "image/jpeg" }
            ".svg" { "image/svg+xml" }
            default { "application/octet-stream" }
        }
        $body = [System.IO.File]::ReadAllBytes($filePath)
        Send-Response -Context $context -StatusCode 200 -ContentType $contentType -Body $body
    }
}
finally {
    $listener.Stop()
    $listener.Close()
}
