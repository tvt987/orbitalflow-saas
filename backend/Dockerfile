# Stage 1: Restore, build, and publish .NET 10 Clean Architecture API
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src

COPY OrbitalFlow.sln ./
COPY src/OrbitalFlow.Domain/OrbitalFlow.Domain.csproj src/OrbitalFlow.Domain/
COPY src/OrbitalFlow.Api/OrbitalFlow.Api.csproj src/OrbitalFlow.Api/
RUN dotnet restore src/OrbitalFlow.Api/OrbitalFlow.Api.csproj

COPY src/ src/
RUN dotnet publish src/OrbitalFlow.Api/OrbitalFlow.Api.csproj -c Release -o /app/publish --no-restore

# Stage 2: Minimal hardened ASP.NET Core 10 runtime image
FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app

ENV ASPNETCORE_URLS=http://+:8080
ENV ASPNETCORE_ENVIRONMENT=Production

USER $APP_UID
COPY --from=build /app/publish ./

EXPOSE 8080
ENTRYPOINT ["dotnet", "OrbitalFlow.Api.dll"]
